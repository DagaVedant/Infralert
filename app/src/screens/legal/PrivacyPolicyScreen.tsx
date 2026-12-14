import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function PrivacyPolicyScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.privacyTitle}</h1>
        <p>
          Infralert is a community road-hazard map. The app can send short event snippets from
          phone sensors, passes near known hazards, votes, and manual text reports to the project
          backend so hazards can be confirmed, updated, or removed.
        </p>
        <p>
          Continuous video, continuous location tracks, and replay clips stay on your device unless
          you choose to export them yourself. The public hazard detail endpoint does not expose
          report photos. Photos are not uploaded from the report flow in this build, and the app
          does not blur faces or license plates because it does not collect those images here.
        </p>
        <p>
          Sign-in is anonymous by default. Your device identifier is used for rate limits, blocked
          devices, and to associate your reports, votes, and passes. You can delete that server-side
          data from Settings. Community export downloads public hazard points, not your private
          account records.
        </p>
        <p>
          Location is used when you confirm a report pin or drive with sensing enabled. Camera and
          motion permissions are requested in context for those features. Offline drafts and queued
          reports are stored in this browser&apos;s localStorage until they can be sent.
        </p>
        <p>
          This policy describes the current Infralert client and backend behavior. It is not legal
          advice. Contact the project maintainers if you need a formal controller notice for your
          deployment.
        </p>
      </div>
    </div>
  );
}
