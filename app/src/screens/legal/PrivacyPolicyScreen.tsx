import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Group } from '../../components/Group';
import { privacyPolicyStrings } from './PrivacyPolicyScreen.strings';
import './PrivacyPolicyScreen.css';

export function PrivacyPolicyScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll">
        <h1 className="privacy-title">{privacyPolicyStrings.title}</h1>
        <Banner>{privacyPolicyStrings.age}</Banner>
        {privacyPolicyStrings.sections.map((section) => (
          <Group key={section.heading} heading={section.heading}>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="privacy-copy" role="listitem">
                {paragraph}
              </p>
            ))}
          </Group>
        ))}
      </div>
    </div>
  );
}
