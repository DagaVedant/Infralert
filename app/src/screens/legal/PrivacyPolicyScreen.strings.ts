export const privacyPolicyStrings = {
  title: 'Privacy policy',
  age: 'You must be 13 or older to use Infralert. The app does not ask your age or date of birth.',
  sections: [
    {
      heading: 'What is collected',
      paragraphs: [
        'A report sends the hazard type, the map point you confirm, whether that point is approximate, optional notes, a random id, and a link when you mark the same hazard. The time is stored when the report is saved.',
        'A vote sends the hazard and your choice of Still there, Fixed, or Not a pothole. Sign-in creates an anonymous account. The app does not ask for your name or phone number.',
        'When you choose to upload kept events from a trip review, each event sends its time, place, GPS accuracy, heading, speed, a short motion trace, and the camera model guess with its confidence. The whole route, video clips, and photos are never sent.',
        'On this phone, Infralert can store a report draft, unsent reports, the sign-in session, a finished guide flag, your vehicle type, drive trips, detection places, motion samples, incident reports, and short event clips.',
      ],
    },
    {
      heading: 'Photos',
      paragraphs: [
        'The report screen does not collect photos. Reports are sent with no photo attached. Public hazard pages do not include a photo.',
        'Camera frames are checked on this phone and are not uploaded. Event clips stay on this phone and are not uploaded. An incident report saved after a hard hit keeps one camera frame on this phone only. Sample road pictures shipped with the app are not taken from your camera.',
        'Supabase keeps a private photo store. This app does not upload report photos. Delete my data removes any photos stored for your account.',
      ],
    },
    {
      heading: 'Location',
      paragraphs: [
        'The map can read your location once to center the view. That reading is not saved or uploaded. A report uploads only the point you confirm.',
        'During a drive, location is watched so a detection can keep its place. Those places stay in the trip on this phone until you upload kept events. Only the point of each kept event is sent. Location is not uploaded as a continuous history.',
      ],
    },
    {
      heading: 'Email',
      paragraphs: [
        'Infralert does not collect an email address. You do not type an email to sign in. The account is anonymous.',
      ],
    },
    {
      heading: 'Where it goes',
      paragraphs: [
        'Reports, votes, and the anonymous account are stored in Supabase. Report notes stay on your account. They are not shown on the public hazard page.',
        'The hazard type and place can appear on the community map and in a community download. Drive trips, motion samples, incident reports, and event clips stay on this phone. Only events you choose to upload leave it.',
        'Map tiles for the area you view are requested from OpenFreeMap. If you share a hazard, the page link goes to the app you choose.',
      ],
    },
    {
      heading: 'How long it is kept',
      paragraphs: [
        'Drafts, unsent reports, your vehicle type, drive trips, incident reports, and event clips stay on this phone until you use Delete my data or clear site data. Clearing site data does not delete server records.',
        'Your reports and votes stay in Supabase until you use Delete my data in Settings. Delete my data also removes server photos tied to your account, signs you out, and recomputes hazards you touched.',
        'A pending pothole or crack leaves the public map after 30 days without a new sighting. A hazard marked Possibly fixed is archived after 14 days without a new sighting. Hazards other than potholes and cracks leave the public map after 7 days without a new sighting. Those map changes do not delete your report row. Rate limit records are deleted after 1 day.',
      ],
    },
    {
      heading: 'Maps and other services',
      paragraphs: [
        'Place search uses Photon from komoot. It receives your search text, and the road crew list sends it hazard places, not yours, to show road names. The road crew list also asks the Overpass API, run by the OpenStreetMap community, for schools and bike lanes in the map area around hazard places, not your location. Directions send your start point and destination to a Valhalla routing server run by the OpenStreetMap community. Opening an incident report sends its place to Photon for the road name and to Open-Meteo for the weather that hour. While Drive or Directions is open, your location rounded to about 11 m is sent to Open-Meteo about every 15 minutes to check for rain. Infralert does not store these requests on its own server.',
        'Maps use OpenFreeMap tiles drawn with MapLibre. A downloaded hazard file can include a Google Maps link for each place. Opening that link sends the coordinates to Google Maps. The app is hosted on Vercel.',
      ],
    },
  ],
} as const;
