import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function TermsOfUseScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.termsTitle}</h1>
        <p>
          By using Infralert you agree that the map and alerts are community-reported
          information, may be incomplete or wrong, and are not an official record for any city
          or road agency. Do not rely on Infralert as your only source for safe driving
          decisions, and do not use the app while you are driving unless it is safe and legal.
        </p>
        <p>
          You must be 13 or older to use the app. Do not submit false hazards or abusive notes,
          or try to manipulate confirmations or votes. Moderators may dismiss hazards and block
          devices that abuse the service.
        </p>
        <p>
          Reports you submit may appear on the public community map. You can delete your data
          from Settings.
        </p>
        <p>
          The software is provided as is, without warranties of accuracy, availability or
          fitness for a particular purpose. To the extent allowed by law, contributors are not
          liable for damage arising from use of the map, alerts or downloaded data.
        </p>
      </div>
    </div>
  );
}
