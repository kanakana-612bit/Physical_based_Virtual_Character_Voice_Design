# Interpreting the evidence in a voice profile

A measurement in an image, a population statistic and an acoustic design control have different meanings even when they share a unit. The profile records enough detail to tell how a value entered the design.

## Image measurements and population references

For a body or face measurement, the feature record contains the image value, unit, statistical center, spread, confidence, image weight and integrated result. Let `m` be the calibrated image measurement, `c` the reference center and `w` the selected image contribution multiplied by landmark confidence. The initial estimate is `w × m + (1 − w) × c`. A feature initialized entirely from statistics starts at the reference center. The record identifies a center drawn from a published median and a center represented by a mean.

The body scale comes from entered height and the image distance from the vertex to the floor plane. Total head height carries that scale between head views. A frontal interpupillary reference provides a fallback scale. When estimating resting mouth width, the model also uses jaw breadth and the selected image style. The profile therefore distinguishes the mouth width depicted by the image from the baseline used for articulation.

## What the acoustic controls describe

| Quantity | Interpretation in the model |
| --- | --- |
| Vocal-tract length | A baseline in centimeters. The pharyngeal length control redistributes length between the pharyngeal and oral regions of the template. |
| Sagittal diameter and frontal width | Dimensions of a synthetic cross section. The area of its neutral ellipse is the product of the two diameters times π/4. Section shape also contributes to the hydraulic loss calculation. |
| Vowel reference formants | F1 and F2 are initialized from published adult Japanese vowel centers for the standard Japanese profile. Higher-formant targets use general voice references and vowel-dependent design factors. Peaks in the transfer function are results of the modeled tract. |
| Fundamental frequency (F0) | The glottal baseline depends on a voice reference, vocal-fold spring setting and baseline tension. A measured F0 in a generated WAV describes the resulting signal. |
| Ventilation and respiratory support | Torso dimensions and capacity estimates set a ventilation ceiling. Respiratory support sets how much of the available capacity the speech model recruits. |
| Wall loss and viscothermal loss | Distributed propagation losses. Shape-dependent hydraulic diameter contributes to the loss assigned to each section. |
| Wall compliance and resonance broadening | Compliance changes the response of the tube walls. Broadening adjusts the widths of resonances. |
| Terminal radiation | An equivalent opening at the lips or nostrils determines the modeled radiated output. |

## Following a correction

A manual vowel correction stores a gain at a position along the tract. For example, 100% denotes the lip end. A change to its width edits the selected vowel. The graph shows the resulting geometry, the transfer function shows the acoustic response, and the preview supplies a waveform for listening. A listener rating and memo record the perceptual result separately from the acoustic calculation.
