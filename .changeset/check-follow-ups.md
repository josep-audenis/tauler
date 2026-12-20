---
"@tauler/agent": patch
"@tauler/mcp": patch
---

`tauler-mcp --data` refuses the gateway config's folder when it is named by a network path too.
`check_dashboard` accepts empty optional fields, and numbers stored as text where they draw (scatter
charts and time axes). It reports a timeline without a usable start date, and the first or last value
of a text field in visuals that only draw numbers, such as a gauge.
