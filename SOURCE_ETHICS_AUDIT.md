# Evidence sources and their roles

CharacterVoiceDesigner uses published summary statistics to set reference values, published equations to compute estimates and acoustic modeling literature to define how the synthetic tract behaves. The source of a value determines how to read it in a profile.

| Source | Use in the implementation |
| --- | --- |
| AIST Anthropometric Database 1991–92, measurement manual | Landmark names, definitions and measurement directions for stature, head dimensions and frontal breadths. |
| AIST/HQL 3D Anthropometric Database 2003, aggregate tables | Young-adult frontal neck-root breadth. The group tables supply a median and standard deviation. The combined reference uses a weighted mean and pooled spread. |
| Published school-age head growth summaries | Means at ages six and eleven anchor a linear interpolation of head dimensions across that age interval. |
| Japanese respiratory function reference equations for ages 10–20, Table 4 | Height and age enter sex-specific regressions for vital capacity and expiratory flow. Each prediction retains its unit and residual spread. |
| *Articulatory positions of Japanese vowels as a function of duration computed from a large-scale spontaneous speech corpus* (2015) | Published adult group means supply the F1 and F2 reference centers of the standard Japanese vowel profile. |
| *Voice parameters predict sex-specific body morphology in men and women* (2016) | General adult voice references for the baseline F0, formants and vocal-tract length. [Publication record](https://doi.org/10.1016/j.anbehav.2015.11.008) |
| *Analysis of vocal tract shape and dimensions using MRI: vowels* (1991) | Methodological basis for relating sagittal dimensions to cross-sectional area. The tract model constructs elliptical sections from design dimensions. [Publication record](https://doi.org/10.1121/1.401949) |
| *Modeling Consonant-Vowel Coarticulation for Articulatory Speech Synthesis* (2013) | Methodological reference for coupling articulatory motion to a glottal source and an acoustic transmission model. [Publication record](https://doi.org/10.1371/journal.pone.0060603) |

The profile's feature records retain the quantity, unit, reference source, evidence category, center, spread and effective image weight. The value used by synthesis can also incorporate a manual design choice. In the intermediate voice profile, the evidence record preserves the estimate, override and effective value alongside the keys of contributing inputs.
