import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function LicensesScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.licensesTitle}</h1>
        <p>
          Infralert application code is owned by the project contributors unless a file says
          otherwise.
        </p>
        <p>
          Map rendering uses MapLibre GL and OpenFreeMap style/tile services under their respective
          open licenses. UI type uses Overpass and Material Symbols. The React, Vite, and Supabase
          client libraries are used under their published open-source licenses.
        </p>
        <p>
          Demo road photos shown in development screens come from RDD2022 (Arya et al., 2022) under
          Creative Commons Attribution-ShareAlike 4.0. Bounding boxes shown with those photos are
          the dataset&apos;s own labels.
        </p>
        <p>
          Full third-party license texts ship with each npm package in node_modules and with the map
          tile provider documentation.
        </p>
      </div>
    </div>
  );
}
