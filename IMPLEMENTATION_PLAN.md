# CharacterVoiceDesigner V0.3 implementation flow

The design workspace turns a set of reference views into a voice profile. The physical preview and the text-to-speech renderer use that profile in different ways.

## From image coordinates to physical sound

1. **Calibrate the reference views.** Set the body, frontal-head and lateral-head landmarks. Entered height supplies the whole-body scale. A shared head-height measurement relates the head views to that scale. Applying the reference makes the calibrated measurements available to the design.
2. **Build the baseline.** The prior resolver supplies a central value, dispersion and evidence for each body or face feature. Image confidence controls the contribution of the measured feature. The resulting parameters set the baseline for the glottal source, breathing support and synthetic tract.
3. **Apply an articulation.** For each Japanese vowel, jaw, tongue and lip settings deform the neutral section sequence. The editor provides 19 area controls and eight width controls, including a lip-end control in each mode. The profile retains the adjustments per vowel.
4. **Synthesize and inspect.** A glottal signal excites the tract. The physical workspace shows tract shape, area and width, transfer peaks, glottal volume velocity, stage spectra and cross sections. The vowel workspace adds a phase-synchronized waveform, a three-dimensional formant view and a time-frequency display. Preview output can use 44.1 or 48 kHz.
5. **Compare nasal articulations.** Bilabial /m/ and alveolar /n/ use a branched oral and nasal waveguide. The closure interval, residual area and velopharyngeal opening shape the transition into the selected vowel. The reference comparison generates both default articulations under the same vowel, source and sample-rate conditions.

## From design controls to connected speech

The intermediate voice profile records an appearance estimate, an optional design override and an effective value for each control. Its identity anchor collects the effective values. The adapter derives a Japanese descriptive caption from these controls. The user can edit the caption and select the inference conditions.

Speaker Inversion trains a speaker embedding from WAV material and matching transcripts. The generation workflow can use the resulting speaker condition. A compiled voice identity links the speaker condition, a style snapshot and calibration measurements. Standard text generation uses 20 inference steps and one candidate. Its output includes playable speech and acoustic measurements such as voiced F0, spectral balance and duration. Optional pitch postprocessing uses the measured F0 and the selected target.

## Comparing outputs

The experiments workspace can compare seeds and independently render a given seed at 4, 8, 12, 16 and 20 inference steps. Evaluation reports record waveform, pitch, spectral and delivery measurements. Generation observations link the inference settings and output digests to the corresponding render. This lets a reader distinguish a design target, a synthesis condition and a measurement made on the returned audio.
