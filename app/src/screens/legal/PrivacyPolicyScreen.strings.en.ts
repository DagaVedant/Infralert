export const privacyPolicyEn = {
  title: 'Privacy policy',
  age: 'You must be 13 or older to use Infralert. The app does not ask your age or date of birth. Optional email sign-in asks you to confirm that you are 13 or older.',
  sections: [
    {
      heading: 'What is collected',
      paragraphs: [
        'A report sends the hazard type, the map point you confirm, whether that point is approximate, optional notes, a random id, and a link when you mark the same hazard. The time is stored when the report is saved.',
        'A vote sends the hazard and your choice of Still there, Fixed, or Not a pothole. Sign-in creates an anonymous account. The app does not ask for your name or phone number. Email sign-in is optional, as described under Email.',
        'When you choose to upload kept events from a trip review, each event sends its time, place, GPS accuracy, heading, speed, a short motion trace, any camera model guess with its confidence, and your vehicle type. Pocket mode events have no camera model guess. The whole route and video clips are never sent. A photo is sent only if you turn on Share hazard photos, as described under Photos.',
        'The upload also says which known hazards you drove over, with the time rounded to the minute and whether you hit them, so the map can notice repairs. It has no places of its own, is stored with the anonymous account id, is never shown publicly, and is removed by Delete my data.',
        'When you choose Share road smoothness on a trip review, the app sends one row for each map square the trip drove through, about 1 km across. A row has the anonymous account id, a random trip id, the square position, the metres driven in it, the number of kept events in it, and how many of those were hard hits. No times, no order of squares, no GPS points, and no motion samples are sent with it.',
        'On this phone, Infralert can store a report draft, unsent reports, the sign-in session, a finished guide flag, your vehicle type, drive trips, detection places, motion samples, incident reports, and short event clips.',
        'Voice marking and Ask by voice are off until you use them. The microphone is then read by a speech model running on this phone. Audio is never saved or sent. A pothole you mark by voice is kept in the trip like any other event and is sent only if you upload it. The speech model and the optional language model are downloaded from Hugging Face on first use and kept on this phone. That download shows Hugging Face your network address.',
      ],
    },
    {
      heading: 'Photos',
      paragraphs: [
        'The report screen does not collect photos. Reports are sent with no photo attached. Public hazard pages do not include a photo.',
        'Camera frames are checked on this phone. Share hazard photos in Settings is off unless you turn it on. When it is on, the frame of each camera detection is blurred on this phone outside the model box and its margin. The box itself stays sharp. Two small models on this phone then look for faces and license plates and blur the ones they find inside the box. They miss some, mostly small or distant ones, so either may still appear in the sharp area. If that check cannot run, no photo is saved. Do not turn on photo sharing if that is a concern. No photo is saved when the sharp area would cover more than half the frame. Only the blurred photo is sent, with the event, when you upload kept events. Pocket mode does not request the camera during a drive, so it creates no camera photos or clips and hard-hit reports from that drive have no photo. Event clips stay on this phone and are not uploaded. An incident report saved after a hard hit keeps one camera frame on this phone only. Sample road pictures shipped with the app are not taken from your camera.',
        'Supabase keeps a private photo store. This app does not upload report photos. Blurred hazard photos are shown only to moderators on the road crew list, through links that stop working after 1 hour. Delete my data removes any photos stored for your account.',
      ],
    },
    {
      heading: 'Location',
      paragraphs: [
        'The map can read your location once to center the view. That reading is not saved or uploaded. A report uploads only the point you confirm.',
        'During a drive, location is watched so a detection can keep its place. Those places stay in the trip on this phone until you upload kept events. Only the point of each kept event is sent. Location is not uploaded as a continuous history.',
        'Road smoothness rows are the only other location data sent. Each one is a coarse map square, as described under What is collected. The squares of one trip are stored together under its random trip id, as an unordered set with no times.',
      ],
    },
    {
      heading: 'Email',
      paragraphs: [
        'Email sign-in is optional and the app works without it. Without it, Infralert does not collect an email address and the account is anonymous.',
        'If you sign in with email, Supabase stores the address to send the sign-in link and to keep your reports, vehicle type, and settings when you change phones. The address is not shown to anyone and is not used for anything else. Download my data includes it. Delete my data removes it with the account.',
      ],
    },
    {
      heading: 'Where it goes',
      paragraphs: [
        'Reports, votes, the account, and the settings of a signed-in account are stored in Supabase. Report notes stay on your account. They are not shown on the public hazard page.',
        'The hazard type and place can appear on the community map and in a community download. Drive trips, motion samples, incident reports, and event clips stay on this phone. Only events you choose to upload leave it.',
        'Road smoothness rows are stored in Supabase. The map shows a square only when at least five phones, each using the app for more than a day and driving at least 100 metres there, have sent rows for it in the last 90 days, and then only rounded totals for that square, which are the phone count, the metres driven, the hazard count, and the hard-hit count.',
        'Map tiles for the area you view are requested from OpenFreeMap. If you share a hazard, the page link goes to the app you choose.',
      ],
    },
    {
      heading: 'How long it is kept',
      paragraphs: [
        'Drafts, unsent reports, your vehicle type, drive trips, incident reports, and event clips stay on this phone until you use Delete my data or clear site data. Clearing site data does not delete server records.',
        'Road smoothness rows stay in Supabase until you use Delete my data in Settings. The map ignores rows not updated in the last 90 days, but they are not deleted automatically.',
        'Your reports and votes stay in Supabase until you use Delete my data in Settings. Delete my data also removes server photos and road smoothness rows tied to your account, signs you out, and recomputes hazards you touched.',
        'A pending pothole or crack leaves the public map after 30 days without a new sighting. A hazard marked Possibly fixed is archived after 14 days without a new sighting. Hazards other than potholes and cracks leave the public map after 7 days without a new sighting. Those map changes do not delete your report row. Rate limit records are deleted after 1 day.',
      ],
    },
    {
      heading: 'Maps and other services',
      paragraphs: [
        'Place search uses Photon from komoot. It receives your search text and the map area or place you search near, and the road crew list sends it hazard places, not yours, to show road names. The road crew list also asks the Overpass API, run by the OpenStreetMap community, for schools and bike lanes in the map area around hazard places, not your location. Directions send your start point and destination to a Valhalla routing server run by the OpenStreetMap community. Opening an incident report sends its place to Photon for the road name and to Open-Meteo for the weather that hour. While Drive or Directions is open, your location rounded to about 11 m is sent to Open-Meteo about every 15 minutes to check for rain. Infralert does not store these requests on its own server.',
        'Maps use OpenFreeMap tiles drawn with MapLibre. A downloaded hazard file can include a Google Maps link for each place. Opening that link sends the coordinates to Google Maps. The app is hosted on Vercel.',
      ],
    },
  ],
};
export type PrivacyPolicyStrings = typeof privacyPolicyEn;
