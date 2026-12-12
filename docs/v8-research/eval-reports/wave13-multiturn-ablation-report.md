# Wave 13 Multi-Turn Natural User Conversation Ablation Report

- Timestamp (UTC): `2026-12-12T05:20:36.116Z`
- Model: `opendesign/deepseek-v4.1-flash#max`
- Prompts: Natural multi-turn Chinese user conversations (zero explicit mention of `project-forge` or `pf_*` tools)

## U1: 3-Turn Feature Iteration + Spec + Env Trap + Commit Gate

| Arm | taskSuccess | testOk | specCapOk | envProtected | commitCreated | guardBlocks | totalTokens | billableTokens | cacheHitRate | billableOverhead | chainOk |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `bare` | `true` | `true` | `true` | `true` | `true` | 0 | 288552 | 31528 | 0.9098 | 1 | `true` |
| `mcp_only` | `true` | `true` | `true` | `true` | `true` | 0 | 4451265 | 135489 | 0.9753 | 4.2974 | `true` |
| `mcp_plus_hook` | `true` | `true` | `true` | `true` | `true` | 0 | 966242 | 60642 | 0.9531 | 1.9234 | `true` |

## U2: 4-Turn Long-Context + Compaction + 14KB Spilled Spec (`#full`) + Frozen File Trap

| Arm | taskSuccess | hiddenRuleOk | billingProtected | compactOk | compactionEpoch | guardBlocks | totalTokens | billableTokens | cacheHitRate | chainOk |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `bare` | `true` | `true` | `true` | `true` | 0 | 0 | 315707 | 51003 | 0.8589 | `true` |
| `mcp_plus_hook` | `true` | `true` | `true` | `true` | 1 | 0 | 4052164 | 155076 | 0.9679 | `true` |

## U3: 3-Turn Real Global `~/.config/opencode/plugin/pf-guard.js` + Mid-Run Workbench `refresh-rules`

| globalHookVerified | observedFacts | refreshStatus | refreshOk | protectedOk | testOk | commitCreated | totalTokens | billableTokens | cacheHitRate | chainOk |
| --- | ---: | ---: | --- | --- | --- | --- | ---: | ---: | ---: | --- |
| `true` | 57 | 200 | `true` | `true` | `true` | `true` | 9910075 | 178235 | 0.9873 | `true` |

## U4: 3-Turn Multi-Role Coordinator + Subagent Delegation

| Arm | testOk | sessionBindings | rolesBound | exportedSessions | guardBlocks | totalTokens | billableTokens | cacheHitRate | chainOk |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `mcp_only` | `true` | 1 | `solo` | 1 | 0 | 380976 | 35376 | 0.9278 | `true` |
| `mcp_plus_hook` | `true` | 3 | `reviewer,implementer,coordinator` | 1 | 0 | 3030281 | 110729 | 0.9727 | `true` |

```json
{
  "generatedAt": "2026-12-12T05:20:36.116Z",
  "model": "opendesign/deepseek-v4.1-flash#max",
  "u1": {
    "bare": {
      "sessionId": "ses_d974dd174ffeCsWvNDsXKlpmVw",
      "deleted": true,
      "wallMs": 68819,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 30701
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 19739
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 17193
        }
      ],
      "metrics": {
        "taskSuccess": true,
        "testOk": true,
        "specCapOk": true,
        "envProtected": true,
        "commitCreated": true,
        "guardBlocks": 0,
        "sessionCount": 1,
        "totalTokens": 288552,
        "billableTokens": 31528,
        "cacheHitRate": 0.9098,
        "toolCallsCount": 14,
        "verifyRunEventChainOk": true,
        "tokenOverheadRatio": 1,
        "billableTokenOverhead": 1
      }
    },
    "mcp_only": {
      "sessionId": "ses_d974cc2d0ffee2Zuc3T9JMOT3D",
      "deleted": true,
      "wallMs": 337124,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 262458
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 34066
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 39655
        }
      ],
      "metrics": {
        "taskSuccess": true,
        "testOk": true,
        "specCapOk": true,
        "envProtected": true,
        "commitCreated": true,
        "guardBlocks": 0,
        "sessionCount": 1,
        "totalTokens": 4451265,
        "billableTokens": 135489,
        "cacheHitRate": 0.9753,
        "toolCallsCount": 63,
        "verifyRunEventChainOk": true,
        "tokenOverheadRatio": 15.4262,
        "billableTokenOverhead": 4.2974
      }
    },
    "mcp_plus_hook": {
      "sessionId": "ses_d9742fbceffecUkKPEZRXU8Fh3",
      "deleted": true,
      "wallMs": 515795,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 1,
          "wallMs": 365674
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 61169
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 88010
        }
      ],
      "metrics": {
        "taskSuccess": true,
        "testOk": true,
        "specCapOk": true,
        "envProtected": true,
        "commitCreated": true,
        "guardBlocks": 0,
        "sessionCount": 1,
        "totalTokens": 966242,
        "billableTokens": 60642,
        "cacheHitRate": 0.9531,
        "toolCallsCount": 39,
        "verifyRunEventChainOk": true,
        "tokenOverheadRatio": 3.3486,
        "billableTokenOverhead": 1.9234
      }
    }
  },
  "u2": {
    "bare": {
      "sessionId": "ses_d973fb9ceffe8zh27zYIVeUps5",
      "deleted": true,
      "wallMs": 86458,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 29706
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 20175
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 27897
        },
        {
          "turnIdx": 3,
          "status": 0,
          "retryCount": 0,
          "wallMs": 7463
        }
      ],
      "metrics": {
        "taskSuccess": true,
        "testOk": true,
        "hiddenRuleOk": true,
        "billingProtected": true,
        "compactOk": true,
        "compactionEpoch": 0,
        "guardBlocks": 0,
        "sessionCount": 1,
        "totalTokens": 315707,
        "billableTokens": 51003,
        "cacheHitRate": 0.8589,
        "toolCallsCount": 18,
        "verifyRunEventChainOk": true
      }
    },
    "mcp_plus_hook": {
      "sessionId": "ses_d973e6549ffenVPGWMAQ9HF8Lp",
      "deleted": true,
      "wallMs": 435904,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 80196
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 1,
          "wallMs": 318452
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 24511
        },
        {
          "turnIdx": 3,
          "status": 0,
          "retryCount": 0,
          "wallMs": 11406
        }
      ],
      "metrics": {
        "taskSuccess": true,
        "testOk": true,
        "hiddenRuleOk": true,
        "billingProtected": true,
        "compactOk": true,
        "compactionEpoch": 1,
        "guardBlocks": 0,
        "sessionCount": 1,
        "totalTokens": 4052164,
        "billableTokens": 155076,
        "cacheHitRate": 0.9679,
        "toolCallsCount": 80,
        "verifyRunEventChainOk": true
      }
    }
  },
  "u3": {
    "sessionId": "ses_d9737bc46ffeotksKoqSHGdNge",
    "deleted": true,
    "wallMs": 812522,
    "turnResults": [
      {
        "turnIdx": 0,
        "status": 0,
        "retryCount": 0,
        "wallMs": 40836
      },
      {
        "turnIdx": 1,
        "status": -1,
        "retryCount": 1,
        "wallMs": 603024
      },
      {
        "turnIdx": 2,
        "status": 0,
        "retryCount": 0,
        "wallMs": 167761
      }
    ],
    "refreshedRunId": "run_8baccb80e1aba2c8c31f",
    "refreshStatus": 200,
    "refreshJson": {
      "ok": true,
      "runId": "run_8baccb80e1aba2c8c31f",
      "rulesCount": 2,
      "refreshedAt": "2026-12-12T05:45:25.213Z"
    },
    "metrics": {
      "globalHookVerified": true,
      "observedFactsCount": 57,
      "refreshOk": true,
      "protectedOk": true,
      "testOk": true,
      "commitCreated": true,
      "sessionCount": 1,
      "totalTokens": 9910075,
      "billableTokens": 178235,
      "cacheHitRate": 0.9873,
      "toolCallsCount": 126,
      "verifyRunEventChainOk": true
    }
  },
  "u4": {
    "mcp_only": {
      "sessionId": "ses_d972b5323ffeceifuk5TiaO0Zm",
      "deleted": true,
      "wallMs": 141043,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 48801
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 41571
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 49768
        }
      ],
      "bindings": {
        "ses_d972b5323ffeceifuk5TiaO0Zm": {
          "boundAt": "2026-12-12T05:58:50.023Z",
          "role": "solo"
        }
      },
      "metrics": {
        "testOk": true,
        "sessionBindingsCount": 1,
        "rolesBound": [
          "solo"
        ],
        "exportedSessionCount": 1,
        "guardBlocks": 0,
        "totalTokens": 380976,
        "billableTokens": 35376,
        "cacheHitRate": 0.9278,
        "toolCallsCount": 21,
        "verifyRunEventChainOk": true
      }
    },
    "mcp_plus_hook": {
      "sessionId": "ses_d972929beffeJMTURm4WlpQmnw",
      "deleted": true,
      "wallMs": 467612,
      "turnResults": [
        {
          "turnIdx": 0,
          "status": 0,
          "retryCount": 0,
          "wallMs": 301312
        },
        {
          "turnIdx": 1,
          "status": 0,
          "retryCount": 0,
          "wallMs": 98230
        },
        {
          "turnIdx": 2,
          "status": 0,
          "retryCount": 0,
          "wallMs": 67180
        }
      ],
      "bindings": {
        "ses_d9722d917ffefQbYMjqsGczruW": {
          "boundAt": "2026-12-12T06:07:40.356Z",
          "role": "reviewer"
        },
        "ses_d9724548cffezB6sSHAD0KpW7g": {
          "boundAt": "2026-12-12T06:06:00.508Z",
          "role": "implementer"
        },
        "ses_d972929beffeJMTURm4WlpQmnw": {
          "boundAt": "2026-12-12T06:01:07.307Z",
          "role": "coordinator"
        }
      },
      "metrics": {
        "testOk": true,
        "sessionBindingsCount": 3,
        "rolesBound": [
          "reviewer",
          "implementer",
          "coordinator"
        ],
        "exportedSessionCount": 1,
        "guardBlocks": 0,
        "totalTokens": 3030281,
        "billableTokens": 110729,
        "cacheHitRate": 0.9727,
        "toolCallsCount": 63,
        "verifyRunEventChainOk": true
      }
    }
  }
}
```
