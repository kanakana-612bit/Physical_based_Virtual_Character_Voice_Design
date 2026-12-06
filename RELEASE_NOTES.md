# CharacterVoiceDesigner release notes

## Version 0.3

### Design workspace

- The Design, Speaker and Experiments/Diagnostics workspaces share a stage navigator, a central work area and a settings inspector. On narrow screens, pane selectors bring each area into view.
- The sidebar holds the speaker portrait, name and profile controls. A profile ZIP restores the settings and its reference images together. A profile JSON restores the settings. Selecting the portrait opens the actions for continuing, loading another profile or creating a profile.
- Image setup displays the full-body front view beside stacked front and side views of the head and neck. Each view supports image selection, landmark editing and enlargement. The application keeps the current design active while a reference edit awaits application or cancellation.
- The physical model groups the articulation view, area function, transfer response, glottal volume velocity, synthesis-stage spectra and cross sections into cards. The calibrated side view has adjustable opacity and editable internal design points.
- The vowel editor provides 19 area controls, including the glottal and lip ends, and eight width controls, including the lip end. Both curves use spline interpolation.

### Audition and analysis

- The physical model and vowel editor share selection, playback and regeneration for five vowels. Continuous playback follows edits to the selected vowel and model parameters. The same control stops playback. A level adjustment uses weighted signal energy and a peak limit to make successive sounds easier to compare.
- The consonant editor pairs /m/ or /n/ with any of the five vowels. Two handles define the start and end of the oral closure. The editor also controls residual area, velopharyngeal opening, nasal radiation and transition timing. The comparison command synthesizes both consonants with the same speaker settings, following vowel and class-specific baseline articulation.
- The generated-waveform display synchronizes its sweep to the rise of the pitch cycle. Seven sweep speeds cover 50 to 50,000 mm/sec, with horizontal scrolling for longer traces. The three-dimensional formant plot shows reference points for the five vowels alongside F1–F3 estimated from the selected tract.
- The frequency spectrum and the three-second mel spectrogram share a 0–12 kHz mel-frequency axis. The top row of the spectrogram shows the latest signal. Both displays analyze the audition audio.
- Profile import restores estimated F0 and speaking-rate targets when an override is unset. An explicit numeric zero is retained for controls that accept it.

## Version 0.2

### Physical synthesis

- A reduced two-mass glottal oscillator drives the vocal tract. A deterministic respiratory trajectory varies pressure, pitch, closure and amplitude through attack, sustain and release. A dual-time-constant return-pressure model feeds acoustic loading back to the source. The prescribed-source option supports direct comparisons.
- The LF-like source includes cycle jitter, shimmer, open-phase aspiration and spectral tilt. The waveguide models distributed wall and boundary-layer loss. Lip and nostril radiation each have aperture-dependent filter coefficients and independent filter state.
- Formant-bandwidth control measures resonances in the oral impulse response. It adjusts pole radii while preserving resonance centers. The physical view compares target and measured F1–F4, and reports H1–H2, harmonic slope and F1 bandwidth after synthesis. The Japanese /a/ area controller uses a smooth starting profile followed by regularized adjustment toward its targets.
- The solver supports doubled internal temporal and spatial resolution and decimates the result with a Blackman-windowed sinc filter. Cross-sectional width and height contribute to local hydraulic wall losses. The project output rate is selectable at 44.1 or 48 kHz.
- For /m/, a single oral path ends in a bilabial closure. For /n/, the tract splits into midline and two lateral paths in the alveolar contact region, then rejoins before lip radiation. The default alveolar contact is at 86% of tract length and the default vowel transition lasts 36 ms. The model scales its vowel-conditioned F2 transition target and the 1.8 kHz synthetic locus floor with tract length.
- During a nasal syllable the same oscillator runs through closure, release and the following vowel. The coupled tract supplies the oral impulse response used for final-vowel bandwidth adjustment. Stage diagnostics report level, periodicity, oral and nasal radiation, source amplitude and returning-wave amplitude for each phase. A comparison export pairs the two WAVs with a JSON record of their generation conditions.

### Speech generation and experiments

- A compiled voice identity groups speaker, style and calibration settings. Standard generation uses 20 inference steps and one candidate, with a lightweight evaluation attached to the result.
- The generation interface selects the model and compute device. Speaker Inversion accepts WAVs and matching transcripts, exposes training parameters and progress, supports cancellation and uses a learned embedding with the matching model for test generation. GPU selection and memory controls are available for training and generation.
- The output archive pairs each generated WAV with a JSON record of the model, seed, guidance, steps, caption, spoken text, output rate, duration, F0 measurement, postprocessing and timing.
- Experiment tools cover seed/F0 comparison, step stability, voice evaluation, generation observation and speaker-conditioning compatibility.

## Version 0.1

The initial release combined character image and profile input, voice-control anchors, VoiceDesign text-to-speech, F0 postprocessing and launchers for Windows and Linux.
