/* Precision-generic kernels, included once per precision by ve_tube_batch.c.
 *   S      type of the stored wave state        C      type used for arithmetic
 *   FN(x)  name suffix                          PACKED packed-vector directive
 *   GEMM   cblas routine for C
 * Arrays are structure-of-arrays: a[section * nb + instance].  The innermost
 * loop always runs over instances, so the vector length is the block size.
 */

/* ---- time domain: the same recursion as synthesizeKellyLochbaumTubeCore ---- */

/* one decimated sample for every instance (bandlimitedDecimate) */
static void FN(decimate_one)(const Tables *tb, int m, int ni, int nb,
                             const S *restrict ring, C *restrict acc,
                             C *restrict y)
{
  const S *x[2 * HALF + 1];
  C c[2 * HALF + 1];
  int n = 0;
  for (int t = -HALF; t <= HALF; t++) {
    const int idx = 2 * m + t;
    if (idx < 0 || idx >= NT) continue;
    x[n] = ring + (size_t)(idx & (RING - 1)) * nb;
    c[n++] = (C)tb->taps[t + HALF];
  }
  for (int i = 0; i < ni; i++) acc[i] = 0;
  int q = 0;
  for (; q + 4 <= n; q += 4) {
    const S *restrict x0 = x[q], *restrict x1 = x[q + 1],
            *restrict x2 = x[q + 2], *restrict x3 = x[q + 3];
    const C c0 = c[q], c1 = c[q + 1], c2 = c[q + 2], c3 = c[q + 3];
    PACKED IVDEP
    for (int i = 0; i < ni; i++)
      acc[i] = acc[i] + (C)x0[i] * c0 + (C)x1[i] * c1 + (C)x2[i] * c2
             + (C)x3[i] * c3;
  }
  for (; q < n; q++) {
    const S *restrict x0 = x[q];
    const C c0 = c[q];
    PACKED IVDEP
    for (int i = 0; i < ni; i++) acc[i] += (C)x0[i] * c0;
  }
  const C ws = (C)tb->wsum[m];
  PACKED IVDEP
  for (int i = 0; i < ni; i++) y[(size_t)m * nb + i] = (S)(acc[i] / ws);
}

/* one-pole wall blend followed by one-pole boundary-layer loss on a new wave */
#define FILTER_STORE(v, idx, WALL, BL, OUT)                                   \
  do {                                                                        \
    const C m_ = wm[idx];                                                     \
    const S wn_ = (S)((C)WALL[idx] + rho * ((v) - (C)WALL[idx]));             \
    WALL[idx] = wn_;                                                          \
    const S v2_ = (S)((v) * (one - m_) + (C)wn_ * m_);                        \
    const S lp_ = (S)((C)BL[idx] + beta * ((C)v2_ - (C)BL[idx]));             \
    BL[idx] = lp_;                                                            \
    OUT[idx] = (S)((C)v2_ - ((C)v2_ - (C)lp_) * mu);                          \
  } while (0)

static void FN(time_block)(const Shared *sh, const Tables *tb, int ni, int nb,
                           const Coef *co, C *restrict y, void *arena)
{
  const C one = 1, d = (C)sh->d, g = (C)sh->g, rho = (C)sh->rho, beta = (C)sh->beta,
          mu = (C)sh->mu, ar = (C)sh->alpha_r, amp = (C)0.68,
          m1 = (C)sh->m1, a1 = (C)sh->a1, m2 = (C)sh->m2, a2 = (C)sh->a2;
  char *mem = (char *)arena;
#define CARVE(type, name, count)                                              \
  type *name = (type *)mem; mem += (size_t)(count) * sizeof(double)
  CARVE(S, bufR, NW1 * nb); CARVE(S, bufL, NW1 * nb);
  CARVE(S, bufNR, NW1 * nb); CARVE(S, bufNL, NW1 * nb);
  CARVE(S, wR, NW1 * nb); CARVE(S, wL, NW1 * nb);
  CARVE(S, bR, NW1 * nb); CARVE(S, bL, NW1 * nb);
  CARVE(S, ring, RING * nb);
  CARVE(C, rc, NW1 * nb); CARVE(C, lc, NW1 * nb); CARVE(C, wm, NW1 * nb);
  CARVE(C, lip, nb); CARVE(C, om, nb);
  CARVE(C, rs, nb); CARVE(C, lm, nb); CARVE(C, lo, nb);
  CARVE(C, s1, nb); CARVE(C, s2, nb); CARVE(C, acc, nb);
#undef CARVE
  memset(arena, 0, (size_t)(mem - (char *)arena));
  for (int k = 0; k < NW1 * nb; k++) {
    rc[k] = (C)co->r[k]; lc[k] = (C)co->lam[k]; wm[k] = (C)co->wm[k];
  }
  for (int i = 0; i < ni; i++) { lip[i] = (C)co->lip[i]; om[i] = (C)co->om[i]; }

  S *R = bufR, *L = bufL, *NR = bufNR, *NL = bufNL;
  for (int n = 0; n < NT; n++) {
    const C src = (n == 0) ? one : (C)0;
    const int first = (n == 0);
    S *restrict ro = ring + (size_t)(n & (RING - 1)) * nb;
    /* glottis -> section 1, lip -> section NW-1, radiation and conditioning */
    PACKED IVDEP
    for (int i = 0; i < ni; i++) {
      const C vg = (S)((src + g * (C)L[i]) * d);
      FILTER_STORE(vg, nb + i, wR, bR, NR);
      const C vl = (S)(lip[i] * (C)R[NW * nb + i] * d);
      FILTER_STORE(vl, (NW - 1) * nb + i, wL, bL, NL);
      const C mouth = (one - lip[i]) * (C)R[NW * nb + i];
      rs[i] += ar * (mouth - rs[i]);
      const C rad = (rs[i] - lm[i]) + lo[i] * om[i];
      lm[i] = rs[i];
      lo[i] = rad;
      const C o = (S)(rad * amp);
      const C p1 = first ? o : s1[i];
      s1[i] = p1 + a1 * (o - p1);
      const C y1 = (S)(o * (one - m1) + s1[i] * m1);
      const C p2 = first ? y1 : s2[i];
      s2[i] = p2 + a2 * (y1 - p2);
      ro[i] = (S)(y1 * (one - m2) + s2[i] * m2);
    }
    /* junction 1: the left-going wave reaching the glottis is not filtered */
    PACKED IVDEP
    for (int i = 0; i < ni; i++) {
      const C r = rc[nb + i], lam = lc[nb + i];
      const C rin = R[nb + i], lin = L[nb + i];
      NL[i] = (S)((r * rin + (one - r) * lin) * lam);
      const C vr = (S)(((one + r) * rin - r * lin) * lam);
      FILTER_STORE(vr, 2 * nb + i, wR, bR, NR);
    }
    for (int j = 2; j < NW; j++) {
      PACKED IVDEP
      for (int i = 0; i < ni; i++) {
        const C r = rc[j * nb + i], lam = lc[j * nb + i];
        const C rin = R[j * nb + i], lin = L[j * nb + i];
        const C vl = (S)((r * rin + (one - r) * lin) * lam);
        const C vr = (S)(((one + r) * rin - r * lin) * lam);
        FILTER_STORE(vl, (j - 1) * nb + i, wL, bL, NL);
        FILTER_STORE(vr, (j + 1) * nb + i, wR, bR, NR);
      }
    }
    { S *t = R; R = NR; NR = t; t = L; L = NL; NL = t; }

    /* streaming 2:1 decimation: only the last RING high-rate samples are kept */
    if (n >= HALF && ((n - HALF) & 1) == 0 && (n - HALF) / 2 < NY)
      FN(decimate_one)(tb, (n - HALF) / 2, ni, nb, ring, acc, y);
  }
  for (int m = (NT - 1 - HALF) / 2 + 1; m < NY; m++)
    FN(decimate_one)(tb, m, ni, nb, ring, acc, y);
}
#undef FILTER_STORE

/* ---- DFT of all instances at once: one matrix multiply ---- */
static void FN(dft)(int ni, int nb, const C *restrict w, const C *restrict y,
                    C *restrict p, double *restrict db)
{
#ifdef USE_BLAS_PATH
  GEMM(CblasRowMajor, CblasNoTrans, CblasNoTrans, 2 * NF, ni, NY,
       (C)1, w, NY, y, nb, (C)0, p, nb);
#else
  for (int k = 0; k < 2 * NF; k++) {
    C *restrict pk = p + (size_t)k * nb;
    const C *restrict wk = w + (size_t)k * NY;
    for (int i = 0; i < ni; i++) pk[i] = 0;
    for (int t = 0; t < NY; t += 8) {
      const C c0 = wk[t], c1 = wk[t + 1], c2 = wk[t + 2], c3 = wk[t + 3],
              c4 = wk[t + 4], c5 = wk[t + 5], c6 = wk[t + 6], c7 = wk[t + 7];
      const C *restrict yt = y + (size_t)t * nb;
      PACKED IVDEP
      for (int i = 0; i < ni; i++)
        pk[i] += c0 * yt[i] + c1 * yt[nb + i] + c2 * yt[2 * nb + i]
               + c3 * yt[3 * nb + i] + c4 * yt[4 * nb + i] + c5 * yt[5 * nb + i]
               + c6 * yt[6 * nb + i] + c7 * yt[7 * nb + i];
    }
  }
#endif
  for (int k = 0; k < NF; k++) {
    IVDEP
    for (int i = 0; i < ni; i++) {
      const double re = p[(size_t)k * nb + i], im = p[(size_t)(NF + k) * nb + i];
      const double pw = re * re + im * im;
      db[(size_t)k * nb + i] = 10.0 * log10(pw > 1e-24 ? pw : 1e-24);
    }
  }
}

/* ---- frequency domain: exact transfer function of the same static tube ----
 * For fixed areas the recursion above is linear and time invariant, so the
 * response at one frequency follows from one pass over the sections, from the
 * lips to the glottis, without any time stepping.
 */
static void FN(freq_block)(const Shared *sh, const Tables *tb, int ni, int nb,
                           const Coef *co, int with_alias, double *restrict db,
                           void *arena)
{
  const C one = 1, d = (C)sh->d, g = (C)sh->g;
  char *mem = (char *)arena;
#define CARVE(type, name, count)                                              \
  type *restrict name = (type *)mem; mem += (size_t)(count) * sizeof(double)
  CARVE(C, rc, NW1 * nb); CARVE(C, lc, NW1 * nb); CARVE(C, wm, NW1 * nb);
  CARVE(C, lip, nb); CARVE(C, om, nb);
  CARVE(C, pre, nb); CARVE(C, pim, nb); CARVE(C, qre, nb); CARVE(C, qim, nb);
  CARVE(C, vre, nb); CARVE(C, vim, nb);
#undef CARVE
  for (int k = 0; k < NW1 * nb; k++) {
    rc[k] = (C)co->r[k]; lc[k] = (C)co->lam[k]; wm[k] = (C)co->wm[k];
  }
  for (int i = 0; i < ni; i++) { lip[i] = (C)co->lip[i]; om[i] = (C)co->om[i]; }

  for (int k = 0; k < NF; k++) {
    for (int i = 0; i < ni; i++) { vre[i] = 0; vim[i] = 0; }
    for (int a = 0; a <= (with_alias ? 1 : 0); a++) {
      const FreqPoint *fp = &tb->fp[a][k];
      const C zr = (C)fp->z[0], zi = (C)fp->z[1];          /* z^-1          */
      const C br = (C)fp->base[0], bi = (C)fp->base[1];    /* z^-1 F, m = 0 */
      const C er = (C)fp->delta[0], ei = (C)fp->delta[1];  /* d/dm          */
      const C kr = (C)fp->common[0], ki = (C)fp->common[1];
      PACKED IVDEP
      for (int i = 0; i < ni; i++) {
        const C m = wm[(NW - 1) * nb + i], s = d * lip[i];
        pre[i] = s * (br + m * er);
        pim[i] = s * (bi + m * ei);
        qre[i] = one; qim[i] = 0;                          /* product of T  */
      }
      for (int j = NW - 1; j >= 1; j--) {
        /* G_0 = 1: the wave arriving at the glottis has no wall filter */
        const C b0r = j > 1 ? br : zr, b0i = j > 1 ? bi : zi;
        const C e0r = j > 1 ? er : (C)0, e0i = j > 1 ? ei : (C)0;
        PACKED IVDEP
        for (int i = 0; i < ni; i++) {
          const C r = rc[j * nb + i], lam = lc[j * nb + i];
          const C mf = wm[(j + 1) * nb + i], mb = wm[(j - 1) * nb + i];
          const C ar_ = lam * (br + mf * er), ai_ = lam * (bi + mf * ei);
          const C ur = pre[i] * ar_ - pim[i] * ai_, ui = pre[i] * ai_ + pim[i] * ar_;
          const C dr = one + r * ur, di = r * ui;
          const C sc = (one + r) / (dr * dr + di * di);
          const C tr = (ar_ * dr + ai_ * di) * sc, ti = (ai_ * dr - ar_ * di) * sc;
          const C nqr = qre[i] * tr - qim[i] * ti, nqi = qre[i] * ti + qim[i] * tr;
          qre[i] = nqr; qim[i] = nqi;
          const C Qr = pre[i] * tr - pim[i] * ti, Qi = pre[i] * ti + pim[i] * tr;
          const C vr_ = r + (one - r) * Qr, vi_ = (one - r) * Qi;
          const C gr = lam * (b0r + mb * e0r), gi = lam * (b0i + mb * e0i);
          pre[i] = gr * vr_ - gi * vi_;
          pim[i] = gr * vi_ + gi * vr_;
        }
      }
      PACKED IVDEP
      for (int i = 0; i < ni; i++) {
        const C m = wm[nb + i];
        const C xr = d * (br + m * er), xi = d * (bi + m * ei);
        const C gr = g * (xr * pre[i] - xi * pim[i]), gi = g * (xr * pim[i] + xi * pre[i]);
        const C dr = one - gr, di = -gi;
        const C inv = one / (dr * dr + di * di);
        const C r1r = (xr * dr + xi * di) * inv, r1i = (xi * dr - xr * di) * inv;
        const C ler = r1r * qre[i] - r1i * qim[i], lei = r1r * qim[i] + r1i * qre[i];
        /* divide by (1 - output_memory z^-1), then apply the common factor */
        const C er_ = one - om[i] * zr, ei_ = -om[i] * zi;
        const C inv2 = (one - lip[i]) / (er_ * er_ + ei_ * ei_);
        const C hr = (ler * er_ + lei * ei_) * inv2, hi_ = (lei * er_ - ler * ei_) * inv2;
        vre[i] += hr * kr - hi_ * ki;
        vim[i] += hr * ki + hi_ * kr;
      }
    }
    IVDEP
    for (int i = 0; i < ni; i++) {
      const double re = 0.5 * (double)vre[i], im = 0.5 * (double)vim[i];
      const double pw = re * re + im * im;
      db[(size_t)k * nb + i] = 10.0 * log10(pw > 1e-24 ? pw : 1e-24);
    }
  }
}
