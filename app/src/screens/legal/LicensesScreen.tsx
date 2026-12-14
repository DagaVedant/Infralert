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
          Maps are drawn with MapLibre GL JS (BSD 3-Clause). Map tiles come from OpenFreeMap,
          using OpenMapTiles and data from OpenStreetMap contributors (Open Database License).
        </p>
        <p>
          Fonts are Overpass (SIL Open Font License 1.1) and Material Symbols (Apache License
          2.0). React and the Supabase client are MIT licensed, as is Vite.
        </p>
        <p>
          Demo road photos come from RDD2022 (Arya et al., 2022) under Creative Commons
          Attribution-ShareAlike 4.0. Bounding boxes shown with those photos are the dataset's
          own labels.
        </p>
      </div>
    </div>
  );
}
