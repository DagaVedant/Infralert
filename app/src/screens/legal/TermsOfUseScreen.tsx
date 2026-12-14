import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function TermsOfUseScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.termsTitle}</h1>
        <p>
          By using Infralert you agree that the map and alerts are community-reported information,
          may be incomplete or wrong, and are not an official record for any city or road agency.
          Do not rely on Infralert as the only source for safe driving decisions.
        </p>
        <p>
          You must be 13 or older to use the app. Do not submit false hazards, abusive notes, or
          attempts to manipulate confirmation, votes, or passes. Moderators may dismiss hazards,
          create feature zones, and block devices that abuse the service.
        </p>
        <p>
          Manual reports and sensor events you choose to send may appear on the community map after
          validation rules run. You can delete your server-side device data from Settings. Offline
          drafts stay on your device until sent or cleared.
        </p>
        <p>
          The software is provided as-is without warranties of accuracy, availability, or fitness
          for a particular purpose. To the extent allowed by law, contributors are not liable for
          damage arising from use of the map, alerts, or exported data.
        </p>
        <p>
          These terms describe the current Infralert product behavior. A deployment operator may
          publish additional terms for their own hosted instance.
        </p>
      </div>
    </div>
  );
}
