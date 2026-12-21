import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Group } from '../../components/Group';
import { PageTitle } from '../../components/PageTitle';
import { privacyPolicyStrings } from './PrivacyPolicyScreen.strings';
import './PrivacyPolicyScreen.css';

export function PrivacyPolicyScreen() {
  return (
    <div className="screen">
      <AppBar showBack />
      <div className="screen-scroll">
        <PageTitle className="privacy-title">{privacyPolicyStrings.title}</PageTitle>
        <Banner>{privacyPolicyStrings.age}</Banner>
        {privacyPolicyStrings.sections.map((section) => (
          <Group key={section.heading} heading={section.heading}>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph} className="privacy-copy">
                {paragraph}
              </p>
            ))}
          </Group>
        ))}
      </div>
    </div>
  );
}
