import { AppBar } from '../../components/AppBar';
import { PageTitle } from '../../components/PageTitle';
import { strings } from '../../strings';

export function TermsOfUseScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll">
        <PageTitle>{strings.legal.termsTitle}</PageTitle>
        {strings.legal.termsParagraphs.map((p) => (
          <p key={p}>{p}</p>
        ))}
      </div>
    </div>
  );
}
