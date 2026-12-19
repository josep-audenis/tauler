# @tauler/react

React components for [Tauler](https://github.com/josep-audenis/tauler): `<DashboardViewer>`, and `<DashboardEditor>` from
`@tauler/react/editor`. Charts use ECharts.

```sh
npm install @tauler/react @tauler/core @tauler/data react react-dom
```

```ts
import "@tauler/react/styles.css";
import "@tauler/react/editor.css"; // only with the editor
```

The viewer offers an expanded view for charts, gauges, tables and matrices. Set
`enableFocus={false}` on `DashboardViewer` to hide the expand buttons. Chart animations
respect the reader's reduced motion preference. Table sorting is local to each view.

See the [repository](https://github.com/josep-audenis/tauler). MIT licence.
