import { AppBar } from '../../components/AppBar';
import { PageTitle } from '../../components/PageTitle';
import { strings } from '../../strings';

export function LicensesScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll">
        <PageTitle>{strings.legal.licensesTitle}</PageTitle>
        {strings.legal.licensesParagraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </div>
  );
}
