/* Batched version of the evaluation that CharactorVoiceLab's inverse solver
 * repeats: area function -> vocal tract impulse response -> spectrum ->
 * resonance peaks (the original time-domain coreTubeResonancesForAreas, kept as
 * baselineCoreTubeResonancesForAreas in ../js/baseline.js).
 *
 * Many area functions are processed at once, with the instance index on the
 * vector axis.  Two solvers are provided:
 *   time : the same Kelly-Lochbaum recursion as app.js, structure of arrays,
 *          streaming decimation, spectrum as one matrix multiply (DFT).
 *   freq : the exact transfer function of the same static tube, evaluated only
 *          at the 293 frequencies that are needed (no time stepping).
 *
 * VE :  ../build_ve.sh, then ../run_ve.sh
 *       (VE_PROGINF shows vector length and vector operation ratio)
 * x86:  ../run_x86.sh, or by hand:
 *       gcc -O3 -march=native -ffp-contract=off -fopenmp -std=c11 \
 *           -Wno-unused-function ve_tube_batch.c -o ve_tube_batch -lm
 *
 * Usage: ve_tube_batch ref.bin [instances] [block] [repeats] [kernel]
 *   ref.bin is written by ../js/export_reference.js from the JavaScript original.
 *   kernel: all (default), time_js, time_f64, time_f32, freq_f64, freq_f64a,
 *           freq_f32.  Selecting one makes VE_PROGINF describe that kernel.
 * Scope: static areas, impulse source, one set of loss parameters per run.
 */
#define _POSIX_C_SOURCE 200809L
#include <math.h>
#include <omp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* cblas on the VE (NLC); plain loops elsewhere or when cblas is unavailable */
#if !defined(NO_BLAS) && !defined(USE_FBLAS) && \
    (defined(__ve__) || defined(USE_CBLAS))
#include <cblas.h>
#define USE_BLAS_PATH 1
#endif

#if defined(__NEC__)
#define IVDEP _Pragma("_NEC ivdep")
#define NEC_PACKED _Pragma("_NEC packed_vector")
#elif defined(__GNUC__) && !defined(__clang__)
#define IVDEP _Pragma("GCC ivdep")
#define NEC_PACKED
#else
#define IVDEP
#define NEC_PACKED
#endif

enum { NS = 20, NW = 40, NW1 = NW + 1, NY = 2048, NT = 2 * NY, NF = 293,
       HALF = 24, RING = 64 };
#define SR_OUT 44100.0
#define SR_HI 88200.0
#define SR_REF 22050.0
static const double PI = 3.14159265358979323846;

static double clampd(double v, double lo, double hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}
static double adj_alpha(double a, double sr) {
  return 1 - pow(1 - clampd(a, 0.000001, 1), SR_REF / sr);
}

/* ---- parameters shared by all instances (from the six loss parameters) ---- */
typedef struct {
  double d, disc, wall_base, rho, beta, mu, g, alpha_r, hfd, resb;
  double m1, a1, m2, a2;
} Shared;

static Shared make_shared(const double *l) {
  const double wall = clampd(l[0], 0, 1), visco = clampd(l[1], 0, 1),
      hfd = clampd(l[2], 0, 1), comp = clampd(l[3], 0, 1),
      resb = clampd(l[4], 0, 1), smooth = clampd(l[5], 0, 1), closure = l[6];
  Shared s;
  const double sec = 35000.0 / SR_HI, scale = sec / (35000.0 / SR_REF);
  const double np = (wall * 0.9 + visco * 1.25 + resb * 0.07 + hfd * 0.018)
                  * (sec * NW / 15.5);
  s.d = exp(-np / NW);
  s.disc = clampd(visco * 0.035 * scale, 0, 0.012);
  s.wall_base = clampd((comp * 0.014 + resb * 0.005 + hfd * 0.004) * scale, 0, 0.026);
  s.rho = adj_alpha(clampd(0.08 + comp * 0.2 + visco * 0.4, 0.06, 0.28), SR_HI);
  const double blmix = clampd((visco * 0.2 + hfd * 0.1 + wall * 0.035) / NW, 0, 0.012);
  s.beta = 1 - exp(-2 * PI * clampd(1250 + comp * 700 + visco * 1550, 900, 4200) / SR_HI);
  s.mu = blmix > 0 ? clampd(blmix, 0, 0.045) : 0;
  s.g = clampd(0.64 + closure * 0.3, 0.52, 0.96);
  s.alpha_r = adj_alpha(clampd(1 - smooth, 0.08, 1), SR_HI);
  s.hfd = hfd;
  s.resb = resb;
  /* output conditioning: two optional one-pole low-pass blends */
  const double mix1 = clampd(hfd * 0.045 + comp * 0.015, 0, 0.075);
  const double cut1 = clampd(9400 - hfd * 2200 - comp * 650, 6200, 9400);
  s.m1 = mix1 > 0.001 ? mix1 : 0;
  s.a1 = 1 - exp(-2 * PI * clampd(cut1, 60, SR_HI * 0.45) / SR_HI);
  const double mix2 = clampd(comp * 0.006, 0, 0.01);
  s.m2 = mix2 > 0.001 ? mix2 : 0;
  s.a2 = 1 - exp(-2 * PI * clampd(1450, 60, SR_HI * 0.45) / SR_HI);
  return s;
}

/* ---- tables: decimation filter, DFT matrix, per-frequency constants ---- */
typedef struct { double z[2], base[2], delta[2], common[2]; } FreqPoint;
typedef struct {
  double taps[2 * HALF + 1];
  double wsum[NY];
  double *w_d;
  float *w_f;
  FreqPoint fp[2][NF];       /* [0]: omega, [1]: omega + pi (alias) */
} Tables;

typedef struct { double re, im; } Z;
static Z zc(double re, double im) { Z z = { re, im }; return z; }
static Z zadd(Z a, Z b) { return zc(a.re + b.re, a.im + b.im); }
static Z zsub(Z a, Z b) { return zc(a.re - b.re, a.im - b.im); }
static Z zmul(Z a, Z b) { return zc(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re); }
static Z zscale(Z a, double s) { return zc(a.re * s, a.im * s); }
static Z zdiv(Z a, Z b) {
  const double n = b.re * b.re + b.im * b.im;
  return zc((a.re * b.re + a.im * b.im) / n, (a.im * b.re - a.re * b.im) / n);
}
static Z one_pole(double alpha, Z z) {      /* alpha / (1 - (1 - alpha) z^-1) */
  return zdiv(zc(alpha, 0), zsub(zc(1, 0), zscale(z, 1 - alpha)));
}

static void make_tables(const Shared *s, Tables *t) {
  const double cutoff = 0.46 / 2;
  for (int q = -HALF; q <= HALF; q++) {
    const double nt = (double)(q + HALF) / (2 * HALF);
    const double win = 0.42 - 0.5 * cos(2 * PI * nt) + 0.08 * cos(4 * PI * nt);
    const double v = 2 * cutoff * q;
    const double sinc = fabs(v) < 1e-12 ? 1 : sin(PI * v) / (PI * v);
    t->taps[q + HALF] = 2 * cutoff * sinc * win;
  }
  for (int m = 0; m < NY; m++) {
    double ws = 0;
    for (int q = -HALF; q <= HALF; q++)
      if (2 * m + q >= 0 && 2 * m + q < NT) ws += t->taps[q + HALF];
    t->wsum[m] = ws;
  }
  t->w_d = malloc(sizeof(double) * 2 * NF * NY);
  t->w_f = malloc(sizeof(float) * 2 * NF * NY);
  for (int k = 0; k < NF; k++) {
    const double om = 2 * PI * (120 + 15 * k) / SR_OUT;
    for (int n = 0; n < NY; n++) {
      t->w_d[(size_t)k * NY + n] = cos(om * n);
      t->w_d[(size_t)(NF + k) * NY + n] = -sin(om * n);
    }
  }
  for (size_t q = 0; q < (size_t)2 * NF * NY; q++) t->w_f[q] = (float)t->w_d[q];
  const double full = t->wsum[NY / 2];
  for (int a = 0; a < 2; a++)
    for (int k = 0; k < NF; k++) {
      const double w = PI * (120 + 15 * k) / SR_OUT + a * PI;  /* at SR_HI */
      const Z z = zc(cos(w), -sin(w));
      const Z W = one_pole(s->rho, z);
      const Z B = one_pole(s->beta, z);
      const Z Fbl = zadd(zc(1 - s->mu, 0), zscale(B, s->mu));
      const Z base = zmul(z, Fbl);
      const Z delta = zsub(zmul(base, W), base);
      Z c = zmul(one_pole(s->alpha_r, z), zsub(zc(1, 0), z));  /* radiation */
      c = zmul(c, zadd(zc(1 - s->m1, 0), zscale(one_pole(s->a1, z), s->m1)));
      c = zmul(c, zadd(zc(1 - s->m2, 0), zscale(one_pole(s->a2, z), s->m2)));
      double dec = 0;
      for (int q = -HALF; q <= HALF; q++) dec += t->taps[q + HALF] * cos(w * q);
      c = zscale(c, 0.68 * dec / full);
      FreqPoint *p = &t->fp[a][k];
      p->z[0] = z.re; p->z[1] = z.im;
      p->base[0] = base.re; p->base[1] = base.im;
      p->delta[0] = delta.re; p->delta[1] = delta.im;
      p->common[0] = c.re; p->common[1] = c.im;
    }
}

/* ---- per-instance coefficients (vectorized over instances) ---- */
typedef struct { double *r, *lam, *wm, *lip, *om, *hi, *mean; } Coef;

static void make_coef(const Shared *s, const double *areas, size_t total,
                      size_t first, int ni, int nb, int round32, Coef *c) {
  for (int h = 0; h < NW; h++) {      /* spatiallyOversampleTubeValues, x2 */
    const double sp = h * 0.5 - 0.25;
    const int fl = (int)floor(sp);
    const int le = fl < 0 ? 0 : (fl > NS - 1 ? NS - 1 : fl);
    const int ri = le + 1 > NS - 1 ? NS - 1 : le + 1;
    const double fr = clampd(sp - le, 0, 1);   /* ends hold the end value */
    IVDEP
    for (int i = 0; i < ni; i++) {
      const size_t row = ((first + i) % total) * NS;
      double a = areas[row + le], b = areas[row + ri];
      a = a > 0.012 ? a : 0.012;
      b = b > 0.012 ? b : 0.012;
      c->hi[h * nb + i] = a + (b - a) * fr;
    }
  }
  for (int i = 0; i < ni; i++) c->mean[i] = 0;
  for (int h = 0; h < NW; h++) {
    IVDEP
    for (int i = 0; i < ni; i++) {
      const double a = c->hi[h * nb + i];
      c->mean[i] += a > 0.05 ? a : 0.05;
    }
  }
  for (int i = 0; i < ni; i++) c->mean[i] /= NW;
  memset(c->r, 0, sizeof(double) * NW1 * nb);
  memset(c->lam, 0, sizeof(double) * NW1 * nb);
  memset(c->wm, 0, sizeof(double) * NW1 * nb);
  for (int j = 1; j < NW; j++) {
    IVDEP
    for (int i = 0; i < ni; i++) {
      double a0 = c->hi[(j - 1) * nb + i], a1 = c->hi[j * nb + i];
      a0 = a0 > 0.04 ? a0 : 0.04;
      a1 = a1 > 0.04 ? a1 : 0.04;
      double r = (a0 - a1) / (a0 + a1);
      r = r < -0.94 ? -0.94 : (r > 0.94 ? 0.94 : r);
      if (round32) r = (double)(float)r;
      double lam = s->d * (1 - s->disc * fabs(r));
      if (round32) lam = (double)(float)lam;
      c->r[j * nb + i] = r;
      c->lam[j * nb + i] = lam;
    }
  }
  for (int w = 1; w <= NW; w++) {
    IVDEP
    for (int i = 0; i < ni; i++) {
      double a = c->hi[(w - 1) * nb + i];
      a = a > 0.05 ? a : 0.05;
      double nar = sqrt(c->mean[i] / a);
      nar = nar < 0.55 ? 0.55 : (nar > 1.8 ? 1.8 : nar);
      double m = s->wall_base * nar;
      m = m < 0 ? 0 : (m > 0.42 ? 0.42 : m);
      if (round32) m = (double)(float)m;
      c->wm[w * nb + i] = m;
    }
  }
  IVDEP
  for (int i = 0; i < ni; i++) {
    const double a = c->hi[(NW - 1) * nb + i];
    double v = a * 0.022;
    v = -0.92 + (v < 0.2 ? v : 0.2);
    c->lip[i] = v < -0.93 ? -0.93 : (v > -0.66 ? -0.66 : v);
    double ap = a < 0.08 ? 0.08 : (a > 12 ? 12 : a);
    const double rad = sqrt(ap / PI) * 0.01;
    double corner = 343 / (2 * PI * rad) * 0.92;
    corner = corner < 1200 ? 1200 : (corner > 8000 ? 8000 : corner);
    const double hp = 1 / (1 + 2 * PI * corner / SR_HI);
    double om = hp * (1 - s->hfd * 0.045 - s->resb * 0.02);
    c->om[i] = om < 0.25 ? 0.25 : (om > 0.94 ? 0.94 : om);
  }
}

/* ---- kernels, one instantiation per precision ---- */
/* js : float state, double arithmetic, as the JavaScript original does */
#define S float
#define C double
#define FN(x) x##_js
#define PACKED
#define GEMM cblas_dgemm
#include "ve_tube_kernel.h"
#undef S
#undef C
#undef FN
#undef PACKED
#undef GEMM
/* f64 */
#define S double
#define C double
#define FN(x) x##_f64
#define PACKED
#define GEMM cblas_dgemm
#include "ve_tube_kernel.h"
#undef S
#undef C
#undef FN
#undef PACKED
#undef GEMM
/* f32 : packed vectors on the VE (twice the elements per instruction) */
#define S float
#define C float
#define FN(x) x##_f32
#define PACKED NEC_PACKED
#define GEMM cblas_sgemm
#include "ve_tube_kernel.h"
#undef S
#undef C
#undef FN
#undef PACKED
#undef GEMM

/* ---- resonance peaks (selectResonancePeaks), vectorized over instances ---- */
static inline double round3(double x) {              /* Number(x.toFixed(3)) */
  return copysign(floor(fabs(x) * 1000.0 + 0.5) / 1000.0, x);
}
typedef struct {
  double *sm, *prom, *lvl, *bp, *bl, *mx, *lf, *rf;
  int *cand, *blocked, *bk, *sel;
} PickWork;

static void pick_peaks(int ni, int nb, double *restrict db, PickWork *p,
                       double *peaks, int *npk) {
  enum { MINSEP = 18, SHOULDER = 12, MAXPK = 6, BIG = 1000000 };
  for (int i = 0; i < ni; i++) p->mx[i] = -1e300;
  for (int k = 0; k < NF; k++) {
    IVDEP
    for (int i = 0; i < ni; i++)
      p->mx[i] = db[k * nb + i] > p->mx[i] ? db[k * nb + i] : p->mx[i];
  }
  for (int k = 0; k < NF; k++) {
    IVDEP
    for (int i = 0; i < ni; i++) db[k * nb + i] = round3(db[k * nb + i] - p->mx[i]);
  }
  for (int k = 0; k < NF; k++) {                       /* 5-point smoothing */
    const int s = k - 2 < 0 ? 0 : k - 2, e = k + 3 > NF ? NF : k + 3;
    for (int i = 0; i < ni; i++) p->sm[k * nb + i] = 0;
    for (int c = s; c < e; c++) {
      IVDEP
      for (int i = 0; i < ni; i++) p->sm[k * nb + i] += db[c * nb + i];
    }
    for (int i = 0; i < ni; i++) p->sm[k * nb + i] /= (e - s);
  }
  for (int k = 1; k < NF - 1; k++) {          /* local maxima and prominence */
    const double *restrict v = p->sm + (size_t)k * nb;
    for (int i = 0; i < ni; i++) { p->lf[i] = v[i]; p->rf[i] = v[i]; }
    for (int c = (k - SHOULDER > 0 ? k - SHOULDER : 0); c < k; c++) {
      IVDEP
      for (int i = 0; i < ni; i++)
        p->lf[i] = p->sm[c * nb + i] < p->lf[i] ? p->sm[c * nb + i] : p->lf[i];
    }
    for (int c = k + 1; c <= (k + SHOULDER < NF - 1 ? k + SHOULDER : NF - 1); c++) {
      IVDEP
      for (int i = 0; i < ni; i++)
        p->rf[i] = p->sm[c * nb + i] < p->rf[i] ? p->sm[c * nb + i] : p->rf[i];
    }
    IVDEP
    for (int i = 0; i < ni; i++) {
      p->cand[k * nb + i] = !(v[i] < v[i - nb] || v[i] <= v[i + nb]);
      p->prom[k * nb + i] = round3(v[i] - (p->lf[i] > p->rf[i] ? p->lf[i] : p->rf[i]));
      p->lvl[k * nb + i] = round3(v[i]);
      p->blocked[k * nb + i] = 0;
    }
  }
  for (int q = 0; q < MAXPK; q++) {          /* greedy selection with spacing */
    for (int i = 0; i < ni; i++) { p->bk[i] = -1; p->bp[i] = -1e300; p->bl[i] = -1e300; }
    for (int k = 1; k < NF - 1; k++) {
      IVDEP
      for (int i = 0; i < ni; i++) {
        const double pr = p->prom[k * nb + i], lv = p->lvl[k * nb + i];
        const int ok = p->cand[k * nb + i] & !p->blocked[k * nb + i];
        const int better = ok & ((p->bk[i] < 0) | (pr > p->bp[i])
                                 | ((pr == p->bp[i]) & (lv > p->bl[i])));
        p->bp[i] = better ? pr : p->bp[i];
        p->bl[i] = better ? lv : p->bl[i];
        p->bk[i] = better ? k : p->bk[i];
      }
    }
    for (int i = 0; i < ni; i++) p->sel[q * nb + i] = p->bk[i] >= 0 ? p->bk[i] : BIG;
    for (int k = 1; k < NF - 1; k++) {
      IVDEP
      for (int i = 0; i < ni; i++) {
        const int dist = k > p->bk[i] ? k - p->bk[i] : p->bk[i] - k;
        p->blocked[k * nb + i] |= (p->bk[i] >= 0) & (dist < MINSEP);
      }
    }
  }
  for (int i = 0; i < ni; i++) { p->bk[i] = -1; npk[i] = 0; }
  for (int out = 0; out < 4; out++) {          /* four lowest, by frequency */
    for (int i = 0; i < ni; i++) p->cand[i] = BIG;
    for (int q = 0; q < MAXPK; q++) {
      IVDEP
      for (int i = 0; i < ni; i++) {
        const int k = p->sel[q * nb + i];
        p->cand[i] = (k > p->bk[i] && k < p->cand[i]) ? k : p->cand[i];
      }
    }
    for (int i = 0; i < ni; i++) {
      const int k = p->cand[i];
      peaks[i * 4 + out] = k < BIG ? 120 + 15 * k : 0;
      npk[i] += k < BIG;
      p->bk[i] = k;
    }
  }
}

/* ---- driver ---- */
typedef enum { T_JS, T_F64, T_F32, F_F64, F_F64A, F_F32, NMODE } Mode;
static const char *MODE_NAME[NMODE] = {
  "time  js-like (f32 state, f64 math)", "time  f64", "time  f32 (packed on VE)",
  "freq  f64", "freq  f64 + alias term", "freq  f32 (packed on VE)" };
static const char *MODE_KEY[NMODE] = {
  "time_js", "time_f64", "time_f32", "freq_f64", "freq_f64a", "freq_f32" };

typedef struct { double *peaks, *db, *ir; int *npk; } Out;
typedef struct { double coef, solve, spectrum, peaks; } Times;

static void *xalloc(size_t bytes) {
  void *p = NULL;
  if (posix_memalign(&p, 128, bytes)) { fprintf(stderr, "out of memory\n"); exit(1); }
  memset(p, 0, bytes);
  return p;
}

/* Runs `total` instances (areas are reused cyclically from `ncase` cases). */
static Times run(Mode mode, const Shared *sh, const Tables *tb, const double *areas,
                 int ncase, int total, int nb, Out *out) {
  const int nblock = (total + nb - 1) / nb;
  double tc = 0, ts = 0, tf = 0, tp = 0;
  int nthreads = 1;
#pragma omp parallel reduction(+ : tc, ts, tf, tp)
  {
#pragma omp single
    nthreads = omp_get_num_threads();
    Coef co;
    co.r = xalloc(sizeof(double) * NW1 * nb); co.lam = xalloc(sizeof(double) * NW1 * nb);
    co.wm = xalloc(sizeof(double) * NW1 * nb); co.lip = xalloc(sizeof(double) * nb);
    co.om = xalloc(sizeof(double) * nb); co.hi = xalloc(sizeof(double) * NW * nb);
    co.mean = xalloc(sizeof(double) * nb);
    void *arena = xalloc(sizeof(double) * (size_t)nb * (14 * NW1 + RING + 32));
    double *y_d = xalloc(sizeof(double) * (size_t)NY * nb);
    float *y_f = xalloc(sizeof(float) * (size_t)NY * nb);
    double *p_d = xalloc(sizeof(double) * (size_t)2 * NF * nb);
    float *p_f = xalloc(sizeof(float) * (size_t)2 * NF * nb);
    double *db = xalloc(sizeof(double) * (size_t)NF * nb);
    PickWork pw;
    pw.sm = xalloc(sizeof(double) * (size_t)NF * nb);
    pw.prom = xalloc(sizeof(double) * (size_t)NF * nb);
    pw.lvl = xalloc(sizeof(double) * (size_t)NF * nb);
    pw.bp = xalloc(sizeof(double) * nb); pw.bl = xalloc(sizeof(double) * nb);
    pw.mx = xalloc(sizeof(double) * nb); pw.lf = xalloc(sizeof(double) * nb);
    pw.rf = xalloc(sizeof(double) * nb);
    pw.cand = xalloc(sizeof(int) * (size_t)NF * nb);
    pw.blocked = xalloc(sizeof(int) * (size_t)NF * nb);
    pw.bk = xalloc(sizeof(int) * nb); pw.sel = xalloc(sizeof(int) * 6 * nb);
    double *pk = xalloc(sizeof(double) * 4 * nb);
    int *np = xalloc(sizeof(int) * nb);

#pragma omp for schedule(static)
    for (int b = 0; b < nblock; b++) {
      const int first = b * nb, ni = total - first < nb ? total - first : nb;
      double t0 = omp_get_wtime();
      make_coef(sh, areas, ncase, first, ni, nb, mode == T_JS, &co);
      double t1 = omp_get_wtime();
      if (mode == T_JS) time_block_js(sh, tb, ni, nb, &co, y_d, arena);
      else if (mode == T_F64) time_block_f64(sh, tb, ni, nb, &co, y_d, arena);
      else if (mode == T_F32) time_block_f32(sh, tb, ni, nb, &co, y_f, arena);
      else if (mode == F_F64) freq_block_f64(sh, tb, ni, nb, &co, 0, db, arena);
      else if (mode == F_F64A) freq_block_f64(sh, tb, ni, nb, &co, 1, db, arena);
      else freq_block_f32(sh, tb, ni, nb, &co, 0, db, arena);
      double t2 = omp_get_wtime();
      if (mode == T_JS) dft_js(ni, nb, tb->w_d, y_d, p_d, db);
      else if (mode == T_F64) dft_f64(ni, nb, tb->w_d, y_d, p_d, db);
      else if (mode == T_F32) dft_f32(ni, nb, tb->w_f, y_f, p_f, db);
      double t3 = omp_get_wtime();
      pick_peaks(ni, nb, db, &pw, pk, np);
      double t4 = omp_get_wtime();
      tc += t1 - t0; ts += t2 - t1; tf += t3 - t2; tp += t4 - t3;
      if (out) {
        for (int i = 0; i < ni; i++) {
          const int n = first + i;
          out->npk[n] = np[i];
          memcpy(out->peaks + 4 * (size_t)n, pk + 4 * i, 4 * sizeof(double));
          for (int k = 0; k < NF; k++) out->db[(size_t)n * NF + k] = db[k * nb + i];
          if (mode <= T_F32)
            for (int m = 0; m < NY; m++)
              out->ir[(size_t)n * NY + m] = mode == T_F32
                  ? (double)y_f[(size_t)m * nb + i] : y_d[(size_t)m * nb + i];
        }
      }
    }
    free(co.r); free(co.lam); free(co.wm); free(co.lip); free(co.om); free(co.hi);
    free(co.mean); free(arena); free(y_d); free(y_f); free(p_d); free(p_f); free(db);
    free(pw.sm); free(pw.prom); free(pw.lvl); free(pw.bp); free(pw.bl); free(pw.mx);
    free(pw.lf); free(pw.rf); free(pw.cand); free(pw.blocked); free(pw.bk);
    free(pw.sel); free(pk); free(np);
  }
  Times t = { tc / nthreads, ts / nthreads, tf / nthreads, tp / nthreads };
  return t;
}

static void read_exact(void *dst, size_t size, size_t n, FILE *f) {
  if (fread(dst, size, n, f) != n) { fprintf(stderr, "ref file is truncated\n"); exit(1); }
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s ref.bin [instances] [block] [repeats] [kernel]\n", argv[0]);
    return 1;
  }
  FILE *f = fopen(argv[1], "rb");
  if (!f) { perror(argv[1]); return 1; }
  char magic[8];
  int dims[4];
  double loss[7];
  read_exact(magic, 1, 8, f);
  read_exact(dims, sizeof(int), 4, f);
  if (memcmp(magic, "VTREF01", 8) || dims[0] < 1 || dims[0] > 1000000 ||
      dims[1] != NS || dims[2] != NY || dims[3] != NF) {
    fprintf(stderr, "unexpected ref file (need %d sections, %d samples, %d bins)\n",
            NS, NY, NF);
    return 1;
  }
  const int M = dims[0];
  read_exact(loss, sizeof(double), 7, f);
  double *areas = xalloc(sizeof(double) * (size_t)M * NS);
  float *ref_ir = xalloc(sizeof(float) * (size_t)M * NY);
  double *ref_db = xalloc(sizeof(double) * (size_t)M * NF);
  int *ref_np = xalloc(sizeof(int) * M);
  double *ref_pk = xalloc(sizeof(double) * 4 * (size_t)M);
  read_exact(areas, sizeof(double), (size_t)M * NS, f);
  read_exact(ref_ir, sizeof(float), (size_t)M * NY, f);
  read_exact(ref_db, sizeof(double), (size_t)M * NF, f);
  read_exact(ref_np, sizeof(int), M, f);
  read_exact(ref_pk, sizeof(double), (size_t)M * 4, f);
  fclose(f);

#ifdef __ve__
  const int def_total = 16384, def_nb = 256;
#else
  const int def_total = 1024, def_nb = 64;
#endif
  const int total = argc > 2 ? atoi(argv[2]) : def_total;
  const int nb = argc > 3 ? atoi(argv[3]) : def_nb;
  const int reps = argc > 4 ? atoi(argv[4]) : 3;
  if (total < 1 || nb < 1 || nb > 4096 || reps < 1) { fprintf(stderr, "bad arguments\n"); return 1; }
  int only = -1;                                     /* -1: every kernel */
  if (argc > 5 && strcmp(argv[5], "all") != 0) {
    for (int mode = 0; mode < NMODE; mode++)
      if (strcmp(argv[5], MODE_KEY[mode]) == 0) only = mode;
    if (only < 0) { fprintf(stderr, "unknown kernel: %s\n", argv[5]); return 1; }
  }

  const Shared sh = make_shared(loss);
  static Tables tb;
  make_tables(&sh, &tb);
#ifdef USE_BLAS_PATH
  const char *dftname = "cblas";
#else
  const char *dftname = "loops";
#endif
  printf("cases %d, benchmark instances %d, block %d, threads %d, DFT: %s, kernel: %s\n",
         M, total, nb, omp_get_max_threads(), dftname, only < 0 ? "all" : MODE_KEY[only]);

  Out out;
  out.peaks = xalloc(sizeof(double) * 4 * (size_t)M);
  out.npk = xalloc(sizeof(int) * M);
  out.db = xalloc(sizeof(double) * (size_t)M * NF);
  out.ir = xalloc(sizeof(double) * (size_t)M * NY);

  printf("\n== agreement with the JavaScript reference (%d cases)\n", M);
  printf("%-36s %10s %10s %10s %11s %9s\n", "kernel", "IR err", "dB err", "dB err",
         "same peaks", "max diff");
  printf("%-36s %10s %10s %10s %11s %9s\n", "", "(rel.max)", "(>-40 dB)", "(mean)",
         "", "[Hz]");
  for (int mode = 0; mode < NMODE; mode++) {
    if (only >= 0 && mode != only) continue;
    run((Mode)mode, &sh, &tb, areas, M, M, nb, &out);
    double ir_err = 0, db_max = 0, db_sum = 0, hz = 0;
    long db_n = 0;
    int same = 0, count_diff = 0;
    for (int n = 0; n < M; n++) {
      double peak = 0, err = 0;
      for (int m = 0; m < NY && mode <= T_F32; m++) {
        const double r = ref_ir[(size_t)n * NY + m];
        if (fabs(r) > peak) peak = fabs(r);
        const double e = fabs(out.ir[(size_t)n * NY + m] - r);
        if (e > err) err = e;
      }
      if (peak > 0 && err / peak > ir_err) ir_err = err / peak;
      for (int k = 0; k < NF; k++) {
        if (ref_db[(size_t)n * NF + k] < -40) continue;
        const double e = fabs(out.db[(size_t)n * NF + k] - ref_db[(size_t)n * NF + k]);
        if (e > db_max) db_max = e;
        db_sum += e;
        db_n++;
      }
      int eq = out.npk[n] == ref_np[n];
      if (!eq) count_diff++;
      for (int q = 0; eq && q < ref_np[n]; q++) {
        const double e = fabs(out.peaks[4 * n + q] - ref_pk[4 * n + q]);
        if (e > hz) hz = e;
        if (e > 0.5) eq = 2;
      }
      same += eq == 1;
    }
    char irs[32];
    if (mode <= T_F32) snprintf(irs, sizeof irs, "%.2e", ir_err);
    else snprintf(irs, sizeof irs, "-");
    printf("%-36s %10s %10.2e %10.2e %5d/%-5d %9.0f", MODE_NAME[mode], irs, db_max,
           db_n ? db_sum / db_n : 0, same, M, hz);
    if (count_diff) printf("   (peak count differs: %d)", count_diff);
    printf("\n");
  }

  printf("\n== throughput (best of %d)\n", reps);
  printf("%-36s %10s %12s | %s\n", "kernel", "seconds", "instances/s",
         "share: coef / solve / DFT / peaks");
  for (int mode = 0; mode < NMODE; mode++) {
    if (only >= 0 && mode != only) continue;
    double best = 1e300;
    Times bt = { 0, 0, 0, 0 };
    for (int r = 0; r < reps; r++) {
      const double t0 = omp_get_wtime();
      const Times t = run((Mode)mode, &sh, &tb, areas, M, total, nb, NULL);
      const double dt = omp_get_wtime() - t0;
      if (dt < best) { best = dt; bt = t; }
    }
    const double sum = bt.coef + bt.solve + bt.spectrum + bt.peaks;
    printf("%-36s %10.4f %12.0f | %4.0f%% %4.0f%% %4.0f%% %4.0f%%\n", MODE_NAME[mode],
           best, total / best, 100 * bt.coef / sum, 100 * bt.solve / sum,
           100 * bt.spectrum / sum, 100 * bt.peaks / sum);
  }
  return 0;
}
