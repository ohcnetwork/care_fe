# Observation charts

The encounter's Observation charts tab and the workspace chart and vitals widgets read their chart sets from one JSON file. CARE ships [`public/config/plots.json`](../public/config/plots.json) with the core vital signs only: blood pressure, pulse, temperature, respiratory rate and SpO2. The vitals widget's default rows come from it too.

## Use your own charts

Set `REACT_OBSERVATION_PLOTS_CONFIG_URL` to the URL of your file. The default is `/config/plots.json`.

- Set it in `.env` at build time, or in `runtime-env.js` to change it without a rebuild (see [Runtime configuration](runtime-configuration.md)).
- Your file replaces the shipped one, so include the vital signs if you want them.
- Serve it from the app's origin, or allow the app's origin with CORS. The app fetches it without caching, so a changed file shows on the next page load.

[`docs/examples/observation-charts.json`](examples/observation-charts.json) has the chart sets that CARE used to ship, with their codes checked against LOINC: vital signs with glucose, height, weight and oxygen, blood gas, respiratory support, and intake and output. Copy it and keep the sets you need.

## Format

A list of chart sets. Each set is a tab of the Observation charts page.

```json
[
  {
    "id": "primary-parameters",
    "name": "Primary Parameters",
    "groups": [
      {
        "id": "pulse",
        "title": "Pulse",
        "type": "line",
        "unit": {
          "system": "http://unitsofmeasure.org",
          "code": "/min",
          "display": "bpm"
        },
        "precision": 0,
        "yAxis": { "min": 40, "max": 160 },
        "series": [
          {
            "codes": [
              {
                "system": "http://loinc.org",
                "code": "8867-4",
                "display": "Heart rate"
              }
            ],
            "qualified_ranges": [
              {
                "title": "Pregnancy",
                "conditions": [
                  {
                    "metric": "patient_tag",
                    "operation": "has_tag",
                    "value": { "value": "<id of your Pregnant tag>" }
                  }
                ],
                "ranges": [
                  {
                    "min": 60,
                    "max": 120,
                    "interpretation": { "display": "Normal" }
                  }
                ]
              },
              {
                "title": "Adults (16 and over)",
                "conditions": [
                  {
                    "metric": "patient_age",
                    "operation": "in_range",
                    "value": { "min": 16, "max": 150, "value_type": "years" }
                  }
                ],
                "ranges": [
                  {
                    "min": 50,
                    "max": 90,
                    "interpretation": { "display": "Normal" }
                  },
                  {
                    "min": 90,
                    "interpretation": { "display": "High", "highlight": true }
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  }
]
```

- **Charts** (`groups`): `type` is `line` (the default), `range` (a low-to-high bar, such as blood pressure, whose series have the role `high` or `low`), `bar` (volumes from zero), or `balance` (fluid in and out per period, whose series have the role `intake` or `output`, with `bucketHours` that divide a day).
- **Series**: the codes of one measurement. Readings of all of its codes are one line, so alias codes merge (as the SpO2 codes do). Codes must match the codes that forms and observation definitions record.
- **Ranges** (`qualified_ranges`): sets of ranges in the shape observation definitions use. See below.
- Files in the first format (`{ "title", "codes" }` per chart) are still read. A chart that isn't valid is left out with a warning in the browser console.

### Ranges for some patients

A series' `qualified_ranges` is an ordered list of sets, each with a `title`, its `conditions` and its `ranges`. For each reading, the first set whose conditions all hold applies, so put sets for some patients (such as pregnancy) above the sets for everyone. A set without conditions holds for every patient. A set with no ranges leaves its patients' readings unflagged, which is how to leave a group out of the defaults below it.

| `metric`          | `operation`             | `value`                                                                                      |
| ----------------- | ----------------------- | -------------------------------------------------------------------------------------------- |
| `patient_age`     | `in_range` / `equality` | `{ "min", "max", "value_type" }` or `{ "value", "value_type" }`; `years`, `months` or `days` |
| `patient_gender`  | `equality`              | `"male"`, `"female"`, …                                                                      |
| `patient_tag`     | `has_tag`               | `{ "value": "<tag ids, comma separated>" }`: holds when the patient has any of them          |
| `encounter_tag`   | `has_tag`               | as `patient_tag`, with `"value_type": "encounter"` or `"patient"`                            |
| `encounter_class` | `equality`              | `"imp"`, `"amb"`, …                                                                          |

- Conditions are judged at each reading's time: the patient's age then, and tags that had not expired by then. Tags have no history, so a tag the patient has now also counts for older readings.
- Encounter conditions hold only for readings of the encounter being viewed.
- Tag ids differ between instances, so the shipped file has no tag conditions. The NEWS2 defaults for the vital signs apply from age 16.
- Ranges in a set are inclusive, and the first range that holds a reading wins. They apply to readings in the chart's `unit` or with no unit. Ranges recorded on a reading (from its observation definition) are used instead.
- Workspace admins can set the same in a chart or vitals widget's settings ("Add ranges for some patients").

## Keep ids stable

Workspace widgets saved with a chart set refer to the set's `id` and its charts' `id`s (older widgets refer to chart titles), so renaming or removing them empties those widgets. Widgets that define their own charts are not affected. Workspace admins can add charts that aren't in this file from the widget's settings.
