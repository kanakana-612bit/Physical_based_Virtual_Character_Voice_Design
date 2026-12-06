# CharacterVoiceDesigner

CharacterVoiceDesigner is a character voice design application. Place landmarks on reference images, shape the vocal tract, and listen to the effect of an edit while a vowel is sounding. The resulting profile also supplies voice characteristics for text-to-speech generation.

**Ver 0.3** · [Implementation specification (日本語)](IMPLEMENTATION_SPEC_0.3.md) · [Release notes](RELEASE_NOTES.md)

## Start the application

| Platform | Start | Stop |
| --- | --- | --- |
| 64-bit Windows | Run `webui.bat`. | Run `stop_webui.bat`. |
| Linux | Run `bash webui.sh` from the project directory. | Run `bash stop_webui.sh`. |

The first launch needs an internet connection to prepare Python, the inference runtime, the Japanese VoiceDesign model, and the audio-analysis packages. Allow time for the initial download and, on Linux, the native build. Later launches reuse the installed components. The launcher opens the application in a browser. For a terminal-only Linux session, run `bash webui.sh --no-browser` and use the address the launcher prints.

The Windows launcher prepares a CPU runtime. On Linux the launcher selects a compatible NVIDIA GPU or the CPU during setup. For an explicit Linux backend selection, use `CVD_BACKEND=cpu` or `CVD_BACKEND=cuda`. The model and inference device for speech generation can then be selected in the **Seed探索** inspector. Images, physical synthesis, and profile editing run in the browser. Text-to-speech, training, and evaluation use local services.

For a quick look at the design workspace, open `index.html` in a browser. Use the platform launcher for the connected speech and experiment workflows.

## Try a voice

1. Open **プロフィールを読み込む** at the top of the left pane and select the [synthetic sample profile](samples/README.md), or choose your own images under **01 画像と特徴点**. Set the speaker name in the same pane.
2. Align the landmarks on the full-body, front-head, and side-head images. Apply the reference to update the design. The summary strip shows vocal-tract length, reference F0, image scale, and reference status.
3. In **02 物理モデル**, select a vowel and press **再生**. Use **連続再生** to hear changes as you adjust the tract or glottal parameters. Press the stop icon to finish.
4. Open **03 声の確認 → 母音の調整** to edit the area or width curve alongside the generated waveform, formant plot, and spectrum. In **子音の調整**, choose a consonant and a following vowel, then press **再生**. For example, selecting /m/ and /a/ produces /ma/.
5. Use **保存** in the left pane to save the project, including its reference images. Opening the portrait gives access to the current speaker, profile loading, and new-profile creation.

## Physical voice design

The full-body image establishes the scale from stature. Head height links the front and side views. The physical model combines measured landmarks with a deformable design template. Its midsagittal height and coronal width define a series of cross sections from the glottis to the lips. The inspector provides separate controls for internal design points, resting geometry, vocal-fold and respiratory parameters, and movement ranges.

Each vowel has 19 area control points and eight width control points. The /m/ and /n/ editor controls the start, end, and residual area of oral closure, the nasal branch, and the transition into the following vowel. Both calibration views support comparison listening, ratings, and notes. Physical audition supports 44.1 and 48 kHz. The physical-model spectrum distinguishes glottal source, tract response, and radiated output. The vowel monitor displays the generated signal, a cycle-synchronized sweep, and three seconds of mel spectral history.

## Speech generation and training

| Workspace | Use |
| --- | --- |
| **04 Seed探索** | Set the TTS backend, device, seed, caption guidance, and F0 correction. Edit the intermediate voice characteristics or regenerate the Japanese VoiceDesign caption from them. |
| **05 話者学習** | On a prepared Linux/CUDA training runtime, add WAV files and enter a transcript for each selected recording. Train a Speaker Inversion embedding and audition it with the matching model. Use recordings authorized for this purpose. |
| **06 最終確認** | Generate one reading of the input text at 20 inference steps. Listen, inspect the acoustic measurements, and save the WAV. The output record pairs the audio with the model, generation settings, text, and evaluation. |

The VoiceDesign backend uses audio.cpp. The v4-Small backend uses the official Irodori runtime and can condition generation on a matching learned embedding. A compiled voice identity links a style snapshot, compatible speaker conditioning, and calibration measurements. Optional pitch correction uses WORLD to measure voiced F0 and Praat PSOLA to move its median toward the design target.

## Experiments and diagnostics

Use **実験・診断** to run a generation observation, check speaker-condition compatibility, compare seeds and step counts, evaluate generated WAVs, or inspect the runtime. The workspace runs one job at a time and displays its progress, logs, and result files. It also exports synthetic vowel and syllable sets as WAV files with JSON metadata.

| Technical reference | Contents |
| --- | --- |
| [API contract](API_CONTRACT.md) | Requests, generation settings, and responses |
| [Observation protocol](OBSERVATION_PROTOCOL.md) · [Speaker compatibility](SPEAKER_CONDITION_COMPATIBILITY.md) | Generation records and speaker-state verification |
| [Benchmarks](BENCHMARK_PROTOCOL.md) · [Archived measurements](benchmark_results/published/README.md) | Seed/F0 and step-count experiments |
| [Audio evaluation](EVALUATION_PROTOCOL.md) | Measurements, comparison groups, and reports |
| [Design principles](DESIGN_PHILOSOPHY.md) · [Implementation map](IMPLEMENTATION_PLAN.md) | How image observations, design parameters, and sound generation relate |
| [Evidence interpretation](EVIDENCE_GAPS.md) · [Reference sources](SOURCE_ETHICS_AUDIT.md) | Origins and interpretation of the model's inputs |
| [Release checks](PUBLIC_RELEASE_AUDIT.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) | Verification procedures, dependencies, and attributions |

The physical design follows the framework described in [the design paper](https://doi.org/10.51094/jxiv.4033).
