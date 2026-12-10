import { AppBar } from '../components/AppBar';
import { SignPanel } from '../components/SignPanel';

type PlaceholderScreenProps = {
  title: string;
  showBack?: boolean;
};

export function PlaceholderScreen({ title, showBack = false }: PlaceholderScreenProps) {
  return (
    <div className="screen">
      <AppBar title={title} showBack={showBack} centerTitle />
      <div className="screen-pad">
        <SignPanel title={title} />
      </div>
    </div>
  );
}
