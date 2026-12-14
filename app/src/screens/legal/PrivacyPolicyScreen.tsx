import { AppBar } from '../../components/AppBar';
import { strings } from '../../strings';

export function PrivacyPolicyScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll" style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        <h1>{strings.legal.privacyTitle}</h1>
        <p>
          Infralert is a community road-hazard map. It sends data to our server when you vote
          on a hazard or submit a report. A report holds the category, the pin location, any
          notes you type and the time. A vote holds the hazard and your choice.
        </p>
        <p>
          This version does not record or upload photos, video, motion sensor data or a history
          of your location. Your location is read when you use it to center the map or place a
          report pin, and your browser asks you first.
        </p>
        <p>
          You are signed in anonymously. A random account ID links your reports and votes, and
          is used for rate limits and to block abuse. We do not ask for your name, email or
          phone number.
        </p>
        <p>
          Other services receive data too. Supabase stores the database and runs the server.
          The website host and OpenFreeMap, which provides the map tiles, receive your IP
          address and normal web request details, and map requests show which area you are
          viewing. There are no ads or analytics.
        </p>
        <p>
          Report drafts, reports waiting to send, your sign-in and app preferences are stored
          in this browser. Server data is kept until you delete it. Delete my data in Settings
          removes your reports and votes from the server and deletes your anonymous account.
        </p>
        <p>
          Public downloads contain hazard points only, not your account ID or notes. You must
          be 13 or older to use Infralert. For privacy questions, contact the team that runs
          this site.
        </p>
      </div>
    </div>
  );
}
