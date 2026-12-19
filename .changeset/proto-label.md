---
"@tauler/react": patch
---

Fix a data value or label `__proto__` breaking charts and then the rest of the page, and one like `constructor`
breaking a later chart. Charts and maps now draw such text with an invisible character inside; clicks still set the
original value.
