// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PrivacyPolicyScreen } from '../../../../../app/src/screens/legal/PrivacyPolicyScreen';

describe('privacy policy disclosures', () => {
  it('names collected data, destinations, retention, age, and current external services', () => {
    render(
      <MemoryRouter>
        <PrivacyPolicyScreen />
      </MemoryRouter>,
    );

    const page = screen.getByRole('heading', { name: 'Privacy policy' }).parentElement!;
    const text = page.textContent ?? '';

    expect(text).not.toMatch(/[;:]/);
    expect(text).not.toMatch(/[^\x00-\x7F]/);
    expect(text).toMatch(/13 or older/);
    expect(text).toMatch(/does not ask your age or date of birth/);
    expect(text).toMatch(/does not collect an email address/);
    expect(text).toMatch(/Email sign-in is optional/);
    expect(text).toMatch(/confirm that you are 13 or older/);
    expect(text).toMatch(/blurred on this phone outside the model box and its margin/);
    expect(text).toMatch(/They miss some, mostly small or distant ones/);
    expect(text).toMatch(/No photo is saved when the sharp area would cover more than half the frame/);
    expect(text).toMatch(/Share hazard photos in Settings is off unless you turn it on/);
    expect(text).toMatch(/Pocket mode does not request the camera during a drive/);
    expect(text).toMatch(/Pocket mode events have no camera model guess/);
    expect(text).toMatch(/The report screen does not collect photos/);
    expect(text).toMatch(/does not upload report photos/);
    expect(text).toMatch(/Event clips stay on this phone and are not uploaded/);
    expect(text).toMatch(/Location is not uploaded as a continuous history/);
    expect(text).toMatch(/A report uploads only the point you confirm/);
    expect(text).toMatch(/optional notes/);
    expect(text).toMatch(/Still there, Fixed, or Not a pothole/);
    expect(text).toMatch(/stored in Supabase/);
    expect(text).toMatch(/stay on this phone/);
    expect(text).toMatch(/Delete my data/);
    expect(text).toMatch(/after 30 days/);
    expect(text).toMatch(/after 14 days/);
    expect(text).toMatch(/after 7 days/);
    expect(text).toMatch(/deleted after 1 day/);
    expect(text).toMatch(/Clearing site data does not delete server records/);
    expect(text).toMatch(/Photon from komoot/);
    expect(text).toMatch(/Valhalla routing server/);
    expect(text).toMatch(/Open-Meteo/);
    expect(text).toMatch(/incident report saved after a hard hit keeps one camera frame on this phone only/);
    expect(text).toMatch(/never sent/);
    expect(text).toMatch(/Maps use OpenFreeMap tiles drawn with MapLibre/);
    expect(text).toMatch(/Google Maps/);
  });
});
