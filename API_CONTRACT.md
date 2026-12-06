# CharacterVoiceDesigner V0.3 API and profile formats

The browser uses the physical voice model for phoneme previews and edits. For text-to-speech it converts the current design into a voice control profile, selects a synthesis backend, and requests a WAV from the Designer service.

## Request a speech sample

Send JSON to `POST /api/audio-cpp/speech`. Use the model identifier returned by `GET /api/tts/backends`. The following fields control generation.

| Field | Accepted value and behavior |
| --- | --- |
| `model`, `input` | A configured model identifier and an utterance of 1–5,000 characters with at least one non-whitespace character. |
| `language`, `seed` | A language tag (default `ja`) and a seed from 0 through 2,147,483,647. |
| `generation_mode`, `num_inference_steps` | `standard_single` generates one candidate in 20 steps. `experimental` accepts 4–100 steps and defaults to 20. |
| `options.caption` | Voice description, up to 2,000 characters. |
| `options.duration_scale` | Duration multiplier from 0.5 to 2. The profile adapter derives its value from the reciprocal of the designed speaking rate. |
| `options.caption_guidance_scale`, `options.speaker_guidance_scale` | Caption guidance from 0.5 to 10 and speaker guidance from 0.5 to 12, with defaults of 2 and 5 respectively. Their effect follows the selected backend's capabilities. |
| `speaker_condition.file` | Managed speaker artifact for a compatible audio.cpp model. |
| `backend_conditioning.speaker_inversion_embedding` | Managed Speaker Inversion artifact for the official v4-Small backend. |
| `postprocess.f0` | Set `enabled` to true, select `target_hz` from 60 to 500 and `strength` from 0 to 1. The service measures the voiced contour and shifts its median toward the target. |
| `postprocess.output_sample_rate_hz` | Select 44,100 or 48,000 Hz for the returned waveform. |

A successful synthesis returns `audio/wav`. With F0 correction, the `X-CVD-F0-Measured-Hz`, `X-CVD-F0-Target-Hz`, `X-CVD-F0-Output-Hz`, and `X-CVD-F0-Shift-Semitones` headers identify the measured pitch, requested target, resulting pitch, and applied shift.

Two optional request objects have independent effects. `observation` records generation and signal measurements and returns `X-CVD-Observation-ID` upon successful persistence. `output_capture` archives the WAV and a companion metadata record. To enable output capture, supply `enabled: true`, `app_version`, `profile_name`, and `f0_target_hz`. The response identifies a saved result with `X-CVD-Output-ID`. The metadata ties model, utterance, seed, generation options, and lightweight evaluation to that result. [Observation protocol](OBSERVATION_PROTOCOL.md)

## Service operations

| Operation | Method and route | Returned data or effect |
| --- | --- | --- |
| Discover backends | `GET /api/tts/backends` | Model capabilities, runtime status, and device choices. |
| Activate or stop a runtime | `POST /api/audio-cpp/activate`, `POST /api/audio-cpp/stop` | Starts the selected configuration or stops its managed runtime. |
| Inspect speaker inputs | `GET /api/runtime/speaker-condition-capabilities?model={id}` | File contract, model dimensions, and native direct-input capability. [Speaker condition compatibility](SPEAKER_CONDITION_COMPATIBILITY.md) |
| Prepare training material | `POST /api/speaker-inversion/samples`, `POST /api/speaker-inversion/samples/update` | Registers a WAV, then associates its identifier with the transcript and training selection. |
| Read the training workspace | `GET /api/speaker-inversion/workspace` | Training environment, registered samples, and available embeddings. |
| Compile and load an identity | `POST /api/voice-identities/compile`, `GET /api/voice-identities/{id}` | Stores or retrieves a manifest linking a model and style settings to selected speaker and calibration resources. |
| Discover experiments | `GET /api/experiments/catalog`, `GET /api/experiments/resources` | Available tools and selectable inputs. |
| Run and monitor a job | `POST /api/experiments/jobs`, `GET /api/experiments/jobs/{id}` | Starts a tool with an options object and returns its status, progress, log, and available artifacts. |
| Cancel a job | `POST /api/experiments/jobs/{id}/cancel` | Requests cancellation and returns the job state. |
| Read output metadata | `GET /api/outputs/{date}/{stem}/metadata` | Retrieves the saved generation record using the two parts of the returned output identifier. |

## Design and control profiles

The application writes a ZIP with a `manifest.json` entry, a `profile.json` entry and the selected reference images. The manifest records the title, application version, save time, and entries for each image. The browser loads its project ZIP format and also accepts a design profile as JSON.

| Field in the design profile | Meaning |
| --- | --- |
| `inputs` | Baseline settings, phonetic target, reference population, image style, applied image weight, and output settings. |
| `landmark_schema`, `landmarks`, `image_calibration` | Landmark definitions, image coordinates, and scale estimates. Full-body stature supplies the scale for total head height. Front and side head views each use that common height to derive their scale. |
| `vocal_tract_geometry` | Centerline controls and sampled sections of the designed 2.5D tract, including sagittal height, coronal width, cross-sectional area, and the assumptions used to derive them. |
| `voice_constraints` | Per-parameter baseline (`center`), baseline editing bounds (`edit_range`), morphological plausibility range, and dynamic movement bounds (`performance_control_range`). |
| `constraint_overrides`, `performance_range_overrides` | User adjustments to baseline values and per-parameter movement bounds. |
| `vowel_area_tuning`, `vowel_width_tuning` | Vowel-specific control gains indexed by position along the tract for area A(x) and width W(x). |
| `nasal_articulation_tuning` | Oral closure, nasal coupling, and timing settings for nasal articulation. |
| `auditory_evaluation_log`, `nasal_auditory_evaluation_log` | Listening ratings and the associated tuning snapshots. |
| `voice_control_profile`, `tts_configuration` | Intermediate voice design and text-to-speech settings. |

The intermediate profile can also be saved as JSON. Its schema, `character_voice_identity_function_0.1`, separates the effective values in `identity_anchor` from the evidence used to obtain them. Each entry in `evidence` records the estimate, an optional design override, the effective value, and its origin. The anchors describe F0, F0 range, breathiness, spectral tilt, vocal tract length scale, brightness, energy, speaking rate, articulation clarity, and breath phrase length. `control_functions` describes their performance responses. The Irodori adapter in `tts_adapters.audio_cpp` derives a Japanese voice description from the design.
