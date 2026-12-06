# TTS generation observation protocol

An observation connects a speech request to its synthesis settings, output measurements, and execution time. The caller receives the generated WAV and an identifier for a separate JSON record.

## Request and retrieval

Add the following member to the JSON body for `POST /api/audio-cpp/speech`. This example enables timing and pitch analysis and asks the runtime to report internal conditioning information.

```json
{
  "observation": {
    "enabled": true,
    "analyze_f0": true,
    "capture_internal_conditions": true
  }
}
```

| Observation option | Behavior |
| --- | --- |
| `enabled` | Enables one observation for this request. Defaults to false. |
| `label` | An optional label of up to 64 ASCII letters, digits, periods, colons, underscores, or hyphens. |
| `include_text` | The default text record consists of a SHA-256 digest, character count, and UTF-8 byte count for each of the utterance and caption. Setting this option to true adds each string to its record. |
| `analyze_f0` | Requests pitch analysis of WAV data. Defaults to true. |
| `capture_internal_conditions` | Marks the request for internal condition information. Defaults to false. |

Read `X-CVD-Observation-ID` from the response after the record has been saved. Pass this opaque identifier to `GET /api/runtime/observations/{id}`. Use `GET /api/runtime/observation-capabilities?model={id}` to inspect the selected model's architecture and expected state dimensions.

## Reading the record

The record uses the schema `cvd_tts_observation_0.2`.

| Field | Meaning |
| --- | --- |
| `model` | Model identifier and available architecture, configuration digest, and checkpoint metadata. |
| `request` | Language, seed, inference steps, text and caption records, generation options, and F0 postprocessing settings. |
| `response.upstream_audio` | Digest and byte count of the backend response. `same_as_returned` records byte equality with the returned waveform. |
| `response.audio` | Digest and byte count of the returned audio. For WAV output the record includes format and duration. Successful pitch analysis adds F0 statistics. |
| `response.postprocess_f0` | Measurements of the applied pitch correction. |
| `internal_conditions.speaker_condition` | Expected dimension and reported state information. With a managed speaker condition, this can include artifact and state digests, shape, and conditioning mode. |
| `timing` | Elapsed seconds for inference, postprocessing, and the complete request. |

For a corrected waveform, compare the backend and returned audio measurements. For a managed speaker state, `matches_input_state` reports whether the runtime's digest matches the digest of the input tensor converted to contiguous little-endian float32. A boolean result indicates that both digests were available for comparison. The `status` field distinguishes completed and failed observations. A failed observation carries an error category, message, and elapsed time. [Speaker condition compatibility](SPEAKER_CONDITION_COMPATIBILITY.md)

## Checking repeatability

Run **観測疎通** in **実験・診断** with the desired step count. The tool requests two generations using the same model, seed, text, and conditioning and compares their WAV bytes. One request enables observation. The report records byte equality. Selecting a managed speaker artifact also checks that the runtime reported the `speaker_inversion` mode and an exact state-digest match.
