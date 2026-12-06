# Version 0.3 release checks

The design interface, landmark calibration and voice-control profile were checked against the V0.3 source. The following results describe individual checks on that revision.

| Check | Result |
| --- | --- |
| Browser code | Eight application scripts and six JavaScript test scripts passed syntax checks. |
| Python code | All 44 Python files in the application root, scripts collection and test suite parsed successfully. |
| Interface references | The application page contained 391 unique element IDs. The landmark regression test resolved all 345 distinct IDs it checked, and all eight scripts linked by the page were present. |
| Landmark calibration | The landmark schema and calibration regression tests passed. |
| Voice controls | The profile and audio.cpp adapter regression tests passed, including the distinction between an unset control override and an explicit numeric zero. |

The browser regression suite also defines interaction checks for the portrait and profile menu, three-view landmark editing, applying reference changes, vowel and nasal tuning, audition routing and switching panes on a narrow screen.

The acoustic measurement and comparison procedure is described in the [voice evaluation protocol](EVALUATION_PROTOCOL.md).
