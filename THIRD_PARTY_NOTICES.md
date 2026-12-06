# Third-party components and notices

## Components distributed with the application

| Component | Use in CharacterVoiceDesigner | License notice |
| --- | --- | --- |
| Lucide | Play, refresh, save, and open-file SVG icons, styled for the dark interface | The [bundled icon license](assets/icons/LICENSE.lucide) contains the ISC notice and the MIT notice for artwork derived from Feather. |
| Three.js r180 | Matrix and vector projection routines for the interactive F1–F3 formant plot | The MIT copyright and permission notice accompanies the routines in [the workspace implementation](workspace.js). |

## Inference, training, and analysis

Setup obtains software and models from their upstream distributions. The following notices describe the components used by the corresponding features.

| Component | Use | Upstream terms and attribution |
| --- | --- | --- |
| audio.cpp | Native inference for caption-conditioned speech | Apache License 2.0. Retain the applicable license, attribution, and NOTICE material with redistributed source or binaries. [Upstream project](https://github.com/0xShug0/audio.cpp) |
| Irodori-TTS | Reference inference and Speaker Inversion training | MIT. Retain its copyright and permission notice with copies. [Upstream project](https://github.com/Aratako/Irodori-TTS) |
| Irodori-TTS-600M-v3-VoiceDesign | Japanese speech conditioned on a voice description | MIT. The model card sets conditions for consent and responsible presentation of synthetic speech. [Model card](https://huggingface.co/Aratako/Irodori-TTS-600M-v3-VoiceDesign) |
| Irodori-TTS-v4-Small | Speaker Inversion training and inference with the matching model | The checkpoint is supplied under the license and use conditions in its [model card](https://huggingface.co/Aratako/Irodori-TTS-v4-Small). |
| pyworld and WORLD | Measurement of the voiced fundamental-frequency contour | pyworld uses the MIT license. For research use, cite the WORLD publication. [Package](https://pypi.org/project/pyworld/) · [WORLD paper](https://doi.org/10.1587/transinf.2015EDP7457) |
| praat-parselmouth and Praat | Waveform pitch adjustment with PSOLA | GPL-3.0-or-later. Preserve the applicable notices and supply corresponding source as required when redistributing binaries. [Package](https://pypi.org/project/praat-parselmouth/) |
| SpeechBrain and ECAPA-TDNN | Optional speaker-embedding evaluator | Apache License 2.0. The model card describes the training corpus and the model's intended use. [Model card](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) |

The setup and training environments also use Python, NumPy, PyTorch, safetensors, PyYAML, and platform-specific build tools. For redistribution of an installed environment, use the licenses and notices shipped with its installed versions.
