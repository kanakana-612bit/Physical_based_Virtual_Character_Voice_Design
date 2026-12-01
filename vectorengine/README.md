# VectorEngine 1.0 声道バッチ評価の再現実験

声道の逆推定が繰り返す評価「断面積関数 → インパルス応答 → スペクトル → 共鳴ピーク」を、大量の条件についてまとめて解く試作です。ホスト（x86）側の結果は再現できています。**VE 実機では未測定で、NEC の `ncc` でのビルドも試していません。**

なぜこの形にしたか、次に何をするかは [docs/background.md](docs/background.md) にまとめています。

## 実験の一覧

| # | 実験 | 実行方法 | 実行場所 | 状態 |
|---|---|---|---|---|
| 1 | 参照データの作成 | `./run_x86.sh` の手順1 | ホスト | 記録あり |
| 2 | C バッチカーネルの一致と速度 | `./run_x86.sh` の手順2〜3 | x86 | 記録あり |
| 3 | JavaScript 周波数領域版の一致と速度 | `./run_x86.sh` の手順4 | ホスト | 記録あり |
| 4 | 合成の処理時間の内訳 | `FULL=1 ./run_x86.sh` | ホスト | 記録あり |
| 5 | 端の補間の修正の影響 | `FULL=1 ./run_x86.sh` | ホスト | 記録あり |
| 6 | **VE での一致と速度** | `./build_ve.sh` → `./run_ve.sh` | VE | **未実施** |

## まず動かす

```sh
cd vectorengine

./run_x86.sh              # 実験1〜3（Node と gcc だけで動く。2 vCPU で1分前後）
FULL=1 ./run_x86.sh       # 実験1〜5（2 vCPU で2〜3分）

./build_ve.sh             # VE 用にビルド
./run_ve.sh               # 実験6
```

結果は `out/<種類>_<日時>/` にテキストで残ります。`build/` と `out/` は Git の管理外です。

## 必要な環境

**ホスト（実験1〜5）**

- Linux と bash、git
- Node.js 22（記録は 22.23.5、x86-64）。npm パッケージは不要
- gcc（記録は 13.3.0）。実験2のみ

**VE（実験6）**

- VectorEngine 1.0 と、それを動かせる VEOS 環境（`ve_exec`）
- NEC コンパイラ `ncc`（想定は 5.4.1、`/opt/nec/ve/ncc/5.4.1/bin/ncc`）
- NEC Numeric Library Collection の BLAS / CBLAS（想定は 3.1.0）。なくても `NO_BLAS=1` でビルドできます
- 参照データ `ref.bin`。VE のホストに Node がなければ、別の PC で作ってコピーします

## 基準にしているコード

このブランチの `app.js` は、CharactorVoiceLab の commit `6bc733b` に次の2つを加えたものです。内容は [RELEASE_NOTES.md](../RELEASE_NOTES.md) にあります。

1. `spatiallyOversampleTubeValues` の端の補間の修正
2. `coreTubeResonancesForAreas` の周波数領域化（`staticTubeResonancesForAreas`）

どちらも変更後のコードが入っているため、比較に使う変更前のコードは `js/baseline.js` に残しています（本体は `6bc733b` のまま、関数名だけ変更）。

| 比較の基準 | 使う場所 |
|---|---|
| `baselineCoreTubeResonancesForAreas`（元の時間領域の評価） | 参照データ、実験3〜5 |
| `baselineSpatiallyOversampleTubeValuesBeforeFix`（修正前の補間） | 実験5の「修正前」だけ |

参照データは、**元の時間領域の評価と、修正後の補間**で作ります。

声道や拘束の値は、`js/test_profile.js` の合成テスト用の値です（実在の人の計測値ではありません）。このファイルと `js/browser_mocks.js`（Node で `app.js` を読み込むための代用品）は、`tests/tube_synthesis_smoke.test.js` の該当部分を固定した写しです。

## ファイル

| ファイル | 役割 |
|---|---|
| `run_x86.sh` | ホスト側の実験をまとめて実行 |
| `build_ve.sh`, `run_ve.sh` | VE 用のビルドと実行 |
| `c/ve_tube_batch.c`, `c/ve_tube_kernel.h` | バッチ版カーネル（時間領域と周波数領域、f32 と f64） |
| `js/export_reference.js` | 参照データ `ref.bin` を作る |
| `js/check_static_tube.js` | `app.js` の周波数領域版を元の評価と比較する |
| `js/bench_synthesis.js` | 合成の処理時間の内訳を測る |
| `js/fix_impact.js` | 端の補間の修正前後を比較する |
| `js/load_app.js` | 上の4本が使う読み込み処理 |
| `results/x86_2026-12-01/` | この手順で取り直したホスト側の記録 |
| `results/ve/RECORD_TEMPLATE.md` | VE の記録のひな形 |

## 実験1：参照データ

```sh
node js/export_reference.js                 # build/ref.bin（512件、seed 1）
```

512件の内訳は、基本5母音、母音の断面を7つの操作量と乱れで変形したもの、無関係な断面（8件に1件）です。20断面、2048サンプル、120〜4500 Hz を 15 Hz 刻みの293点です。

`ref.bin`（約5.5 MB）はリポジトリに含めていません。実行すると SHA-256 を記録値と比べて表示します。

| 対象 | 記録値（SHA-256） |
|---|---|
| `ref.bin` | `cd461166265cfcf4cf03642be6f3688817ee69d372bb48282b1cfc3137fc24d9` |
| `app.js`（改行を LF にそろえた値） | `37df45059589371c891c92a562b2c322ab2e06ee00edacd41de54dc7aac07d1c` |

`app.js` を変えたり Node の版が違ったりすると、値が変わることがあります。その場合は、同じ `ref.bin` をホストと VE の両方で使えば比較できます。

## 実験2：C バッチカーネル（x86）

`./run_x86.sh` が次の指定でビルドします。`-ffp-contract=off` は、JavaScript と同じ丸めにするためです。

```sh
gcc -O3 -march=native -ffp-contract=off -fopenmp -std=c11 -Wno-unused-function \
    c/ve_tube_batch.c -o build/ve_tube_batch -lm
build/ve_tube_batch build/ref.bin 4096 64 3        # 件数 ブロック長 反復回数 [方式]
```

方式は `all`（既定）、`time_js`、`time_f64`、`time_f32`、`freq_f64`、`freq_f64a`、`freq_f32` です。DFT に CBLAS を使う場合は `CBLAS_LIBS="-lopenblas" ./run_x86.sh` のように指定します。

出力の見方：

| 表 | 列 | 意味 |
|---|---|---|
| agreement | `IR err` | 応答波形の最大差（参照の最大値との比）。時間領域のみ |
| | `dB err` | スペクトルの差の最大と平均（−40 dB 以上の帯域） |
| | `same peaks` | 共鳴ピークの数と周波数がすべて一致した件数 |
| throughput | `instances/s` | 件/秒（反復のうち最速） |
| | `share` | 係数の準備、求解、DFT、ピーク抽出の割合 |

記録（Xeon 2.1 GHz、2 vCPU の共有環境、DFT は素朴なループ、4096件、ブロック長64）：

| 方式 | スペクトル最大差 [dB] | 同じピーク | 1スレッド [件/秒] | 2スレッド [件/秒] |
|---|---:|---:|---:|---:|
| time js-like | 0（波形もビット一致） | 512/512 | 1,206 | 2,408 |
| time f64 | 0.001 | 512/512 | 2,283 | 4,357 |
| time f32 | 0.001 | 512/512 | 4,165 | 8,586 |
| freq f64 | 0.001 | 512/512 | 31,376 | 64,046 |
| freq f64 + alias | 0.001 | 512/512 | 17,718 | 34,498 |
| freq f32 | 0.001 | 512/512 | 48,075 | 88,381 |

速度は共有環境のため、実行ごとに揺れます。一致の列は同じになるはずです。

## 実験3：JavaScript 周波数領域版

```sh
node js/check_static_tube.js          # build/ref.bin の断面を使う
```

共鳴周波数か、生成される母音 /a/ の断面が1件でも違うと、終了コード1になります。

| 項目 | 記録 |
|---|---|
| 同じ共鳴周波数 | 512/512 |
| ピークの全項目が同一 | 386/512（差は最大で level 0.002 dB、prominence 0.001 dB、帯域幅 0） |
| 評価1回 | 元 9.71 ms → 周波数領域 0.59 ms |
| 母音 /a/ の断面生成（評価9回） | 87.6 ms → 5.8 ms、断面は同一 |

## 実験4：合成の処理時間

```sh
node js/bench_synthesis.js
```

| 処理（記録） | 時間 |
|---|---:|
| 二質量声帯と管モデルの1秒分（内部2倍） | 211.6 ms |
| 　うち時間更新 | 127.5 ms |
| 　うち間引き | 82.2 ms |
| 共鳴の評価1回：元 / 周波数領域 | 10.39 / 0.71 ms |
| 母音 /a/ の合成、断面調整の再計算あり：元 / 周波数領域 | 553 / 377 ms |
| 母音 /a/ の合成、断面調整はキャッシュ：元 / 周波数領域 | 373 / 372 ms |

母音の合成時間は、実行ごとに2割前後揺れることがあります。

## 実験5：端の補間の修正の影響

```sh
node js/fix_impact.js
```

2万件の乱数入力で、修正後の関数が別に書いた参照式と一致し、修正前と値が違うのは配列の先頭側の端だけであることも確認します。

母音の共鳴（Hz、刻み 15 Hz、内部2倍、修正前 → 修正後）：

| 母音 | F1 | F2 | F3 | F4 | 断面積の最大変化 |
|---|---:|---:|---:|---:|---:|
| a | 660 | 1545 → 1560 | 2775 → 2790 | 3735 → 3765 | 1.86% |
| i | 495 | 1920 | 2895 → 2910 | 3750 → 3810 | 0 |
| u | 465 | 1440 → 1455 | 3075 → 3105 | 4065 → 4110 | 0 |
| e | 600 | 1725 → 1740 | 2835 → 2865 | 3795 → 3855 | 0 |
| o | 615 | 1275 → 1290 | 3060 → 3075 | 3870 → 3900 | 0 |

/a/ は目標の共鳴に合わせて断面積を調整するため、断面積も変わります。音節ごとの波形の差は [results/x86_2026-12-01/6_fix_impact.txt](results/x86_2026-12-01/6_fix_impact.txt) にあります。聴感の評価と鼻音の音量の較正はやり直していません。

## 実験6：VE で実行する

### 1. NLC を用意する

導入済みならこの手順は不要です。システムに入れず、`~/ve-nlc` に展開する場合は次のとおりです（`curl`、`rpm2cpio`、`cpio` が必要）。

```sh
BASE=https://sxauroratsubasa.sakura.ne.jp/repos/community/sdk/sdk_el8/nlc/3.1.0-2403-1
mkdir -p ~/ve-nlc/rpm ~/ve-nlc/root
cd ~/ve-nlc/rpm
for p in nec-nlc-base-3.1.0-2.2-1.el8.noarch.rpm \
         nec-blas-ve-3.1.0-2.6-1.el8.x86_64.rpm \
         nec-blas-ve-devel-3.1.0-2.6-1.el8.x86_64.rpm; do
  curl -fLO "$BASE/$p"
done
cd ~/ve-nlc/root
for p in ~/ve-nlc/rpm/*.rpm; do rpm2cpio "$p" | cpio -idmu --quiet --no-absolute-filenames; done
```

この URL と版からの取得は、この手順書を書いた環境では試していません。取得できない場合は、NEC の配布元で現在の場所を確認してください。

### 2. ビルド

```sh
cd vectorengine
./build_ve.sh
```

`ncc`、NLC（`~/ve-nlc` の下、次に `/opt/nec/ve/nlc`）、VE 用の実行時ライブラリの場所を自動で探します。違う場所にある場合は指定します。

| 指定 | 内容 |
|---|---|
| `NCC=/…/ncc` | コンパイラ（導入先ディレクトリでも可） |
| `NLC_DIR=/…/nlc/3.1.0` | NLC の版ディレクトリ |
| `AURLIC_DIR=/…` | `ncc` の起動に必要な `libaurlic.so.1` の場所 |
| `NO_BLAS=1` | NLC を使わない（DFT は素朴なループ） |
| `EXTRA_CFLAGS="…"` | 追加の指定（例：`-ftrace`） |

`ncc` の起動には、ホスト側の `libaurlic.so.1`（パッケージ `aurlic-lib`）が必要な場合があります。コンパイラの診断（`-report-all`）は `build/ve_tube_batch.L` に出ます。

### 3. 参照データ

VE のホストに Node があれば `node js/export_reference.js` で作ります。なければ別の PC で作り、`build/ref.bin` にコピーします（SHA-256 を確認してください）。

### 4. 実行

```sh
./run_ve.sh                                              # 1コアと8コア、ブロック長256
BLOCKS="64 128 256 512" THREADS="1 8" ./run_ve.sh        # ブロック長の比較
VE_EXEC_OPTS="-N 0" ./run_ve.sh                          # VE ノードの指定
```

スレッド数とブロック長の組み合わせごとに全方式を1回実行し、その後、方式を1つずつ実行します（最後に指定したスレッド数）。1つずつの実行では、`VE_PROGINF` の値がその方式のものになります（一致の確認と準備の分も少し含みます）。件数は `INSTANCES`（既定16384）、反復は `REPS`（既定3）です。

### 5. 確認する順番

1. 冒頭の行の `DFT: cblas`（`NO_BLAS=1` なら `loops`）
2. `agreement` の表の `same peaks` が 512/512 になること（x86 では全方式が 512/512）。違う場合は `dB err` と `max diff` で差の大きさを確認します。`js-like` は x86 ではビット一致ですが、VE では積和演算の扱いなどで微小な差が出る可能性があります
3. `throughput` の表の `instances/s`
4. PROGINF の平均ベクトル長（ブロック長に近いか）とベクトル演算率
5. f32 が f64 より速くならない場合は、`build/ve_tube_batch.L` で packed ベクトル化されたかを確認します。コードは `packed_vector` 指示行を使っています。追加のコンパイラ指定が必要かは、NEC のマニュアルで確認してください（未確認）

### 6. 記録する

[results/ve/RECORD_TEMPLATE.md](results/ve/RECORD_TEMPLATE.md) をコピーして記入し、`out/` のテキストと一緒に残します。

### 判断の目安（提案、未確定）

- 共鳴ピークが参照データと一致する
- 同じサーバーの CPU 全コアに対して、約5倍以上の速度が出る

CPU 側は、同じサーバーで `INSTANCES=16384 ./run_x86.sh` を実行して比べます。DFT の条件をそろえるには、`CBLAS_LIBS` に最適化された BLAS を指定してください。時間領域の方式は、DFT の実装で速度が変わります。

## 困ったとき

| 症状 | 対処 |
|---|---|
| `ncc` が `libaurlic.so.1` を開けない | そのファイルがあるディレクトリを `AURLIC_DIR` に指定する。`~/ve-nlc` の下にあれば自動で使います |
| `cblas.h` が見つからない | `NLC_DIR` を指定する。または `NO_BLAS=1` |
| VE の実行時に共有ライブラリが見つからない | そのディレクトリを `VE_LD_LIBRARY_PATH` に設定してから `./run_ve.sh` を実行する |
| `Exec format error` | VE のプログラムは直接起動せず、`ve_exec` 経由で起動する（`run_ve.sh` はそうします） |
| `ref.bin` の SHA-256 が記録と違う | Node の版と `app.js` の変更を確認する |

## 適用範囲と未確認の点

- 対象は、断面積が時間変化しない、インパルス音源の場合だけです。自励振動の声帯、子音の調音変化、鼻腔の分岐は含みません。
- 損失パラメータは1回の実行で1組です。断面は20、内部は40に固定しています。
- 周波数領域版は、元の2048サンプルでの打ち切りと、間引きの折り返し成分を再現しません（`freq f64 + alias` は折り返しを含みます）。
- VE 用のスクリプトは、代わりの `ncc` と `ve_exec`（中身は gcc）で動作を確かめただけです。`ncc` の指定（`-report-all`、`-ftrace` など）、`VE_PROGINF` などの環境変数、`_NEC` で始まる指示行は、NEC のマニュアルと照合していません。
- GPU との速度比較はしていません。

## 既存のテストの状況（2026-12-01）

JavaScript のテスト6本のうち4本が成功し、次の2本は失敗します。

- `tests/tube_synthesis_smoke.test.js`
- `tests/physical_model_workspace.test.js`

どちらも最初の画面構成の確認で止まります。テストは別の画面構成（見出し「CharacterVoiceDesigner Ver 0.2」）を前提にしていて、このブランチの `index.html` は「Character Voice Design Lab … Public Preview」です。テストと `index.html` は `main` と同じで、この実験の追加では変えていません。

`index.html` と対応する CharactorVoiceLab `6bc733b` のテストで、このブランチの `app.js` を確認した結果は次のとおりです。

- 画面構成のテスト（`physical_model_workspace`）は成功します。
- 合成テストは元のコードでも失敗します。例外で止めずに実行すると、失敗は内部の倍率が元の設定で8項目、2倍で9項目です。どちらも元の `app.js` と同じ項目です。元の設定の出力は、元の `app.js` と完全に同じでした。2倍の出力は、周波数領域化の前（端の修正だけ）と完全に同じでした。

同じ確認をするには、CharactorVoiceLab を手元に置き、リポジトリの直下で次を実行します。

```sh
git -C <CharactorVoiceLab の場所> show 6bc733b:tests/tube_synthesis_smoke.test.js |
  sed 's/throw new Error(/console.log("FAIL:", /g' > tests/_logged.test.js
node tests/_logged.test.js | grep '^FAIL:'
rm tests/_logged.test.js
```

倍率を2にする場合は、`_logged.test.js` の `global.CVD_PHYSICAL_TUBE_OVERSAMPLING = 1;`（行頭の2か所）を `2` に変えて実行します。10分以上かかります。
