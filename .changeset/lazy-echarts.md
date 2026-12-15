---
"@tauler/react": patch
---

Load ECharts on demand with the first chart, so pages without charts never download it and the
initial bundle shrinks (968 → 394 kB minified in the basic example).
