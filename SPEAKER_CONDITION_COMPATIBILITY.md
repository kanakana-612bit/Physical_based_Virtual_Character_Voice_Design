# Speaker condition compatibility

A speaker embedding supplies a sequence of conditioning vectors to a particular synthesis model. CharacterVoiceDesigner checks the artifact format, the target model's dimensions, the association of an artifact with a checkpoint, and the input supported by the runtime.

## Artifact and model contract

| Item | Representation or check |
| --- | --- |
| Container | Safetensors file with the suffix `.speaker.safetensors`. |
| Tensor | The key `speaker_embedding` contains a rank-two floating-point tensor with finite values. |
| Shape | First dimension is a positive token count. The reference token count is 16. The second dimension matches the selected model's `speaker_dim`. |
| Model | The configuration declares support for a speaker condition. The inspection report describes its speaker dimension and relevant weights. |
| Provenance | A companion JSON record can bind the artifact's SHA-256 digest to the model configuration digest and, when available, the checkpoint digest. |

The compatibility tool can generate a deterministic format fixture from a seed, token count, and initialization scale. Its purpose is to exercise the serialization and dimension checks. A trained artifact represents the state optimized during Speaker Inversion with a particular model.

## Native input and observation

For the audio.cpp backend, query `GET /api/runtime/speaker-condition-capabilities?model={id}`. The service inspects the executable for the direct input and state observation capabilities. Use `available.speaker_inversion_direct_inference` to check the combination of the model branch and runtime input. Use `available.speaker_state_observation` to check support for reporting the state digest.

Select a managed artifact using `speaker_condition.file` in the speech request. The bridge validates the file and model contract and checks any supplied provenance record. A compatible native runtime loads the state into the speaker conditioning branch.

| Response header | Meaning |
| --- | --- |
| `X-CVD-Speaker-Artifact-SHA256` | SHA-256 of the serialized input artifact. |
| `X-CVD-Speaker-Condition-Shape` | Dimensions of the selected input where available. |
| `X-CVD-Speaker-State-SHA256` | SHA-256 of the state reported by the native runtime. The input comparator converts the tensor to contiguous float32 in row-major, little-endian order. |
| `X-CVD-Speaker-State-Shape` | Token count and vector dimension reported by the runtime. |
| `X-CVD-Speaker-Condition-Mode` | Reported conditioning mode, such as `speaker_inversion`. |

For official v4-Small generation, the request selects a training-workspace artifact using `backend_conditioning.speaker_inversion_embedding`. The service resolves that managed name and checks the model association recorded in its companion metadata when present. [Speech request contract](API_CONTRACT.md)

## Running a compatibility check

1. Open **実験・診断** and select **Speaker互換性**.
2. Choose one or more registered artifacts. Enable the format fixture to exercise the file contract, or enable checkpoint hashing to record the digest of the model weights.
3. Run the check and open the job's report. Review the model's speaker dimension, each artifact's shape and numerical statistics, its model-binding status, and the runtime's direct-input capability.
4. To compare an input state with the state used in a generation, select the artifact in **観測疎通** and inspect the digest comparison. [Observation protocol](OBSERVATION_PROTOCOL.md)

The command-line verifier accepts repeated `--embedding` arguments, `--create-format-fixture`, and `--hash-model`. Its results include a JSON compatibility report, a Markdown summary, and a YAML training-configuration reference derived from the target model.
