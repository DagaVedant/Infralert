export const howItWorksStrings = {
  title: 'How it works',
  sections: [
    {
      heading: 'What the camera and sensors do',
      paragraphs: [
        'In drive mode the phone camera looks at the road and a detection model runs on the phone. Camera frames are not uploaded.',
        'The motion sensor feels sharp jolts. The location sensor gives each detection a place. A hazard is more likely to be real when the camera and the jolt agree.',
        'Hazards only reach the community map when you choose to send them.',
      ],
    },
    {
      heading: 'How well the model works',
      paragraphs: [],
    },
    {
      heading: 'What the app cannot detect',
      paragraphs: [
        'It can miss damage at night, in heavy rain, in glare or when the phone is badly mounted.',
        'It can confuse a pothole with a patch, a speed bump or a rail crossing.',
        'Cracks are harder than potholes and it misses many of them.',
        'It does not measure depth or repair cost. A report is a hint for people to check, not an official record.',
      ],
    },
  ],
} as const;
