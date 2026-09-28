import { darkenColor, lightenColorWithAlpha, stringToColour } from '@/lib/utils';

interface AvatarProps {
  size?: string;
  name?: string;
}

const CustomAvatar = ({ name = 'Guest', size = '40' }: AvatarProps) => {
  const NAME = name || 'Guest';
  const nameColour = stringToColour(NAME);
  const lightColor = darkenColor(`${nameColour}`, 90);
  const darkColor = lightenColorWithAlpha(`${nameColour}`, 5);

  return (
    <div
      style={{
        width: `${size}px`,
        minWidth: `${size}px`,
        height: `${size}px`,
        background: '#FFFFFF',
      }}
      className="rounded-full border border-white relative"
    >
      <div
        style={{
          color: lightColor,
          background: darkColor,
          gap: '1.5px',
        }}
        className="flex items-center rounded-full justify-center text-sm font-bold h-full w-full"
      >
        <span>{NAME?.split(' ')?.[0]?.charAt(0)?.toUpperCase() || 'G'}</span>
        {NAME?.split(' ')?.[1] ? <span>{NAME?.split(' ')?.[1]?.charAt(0)?.toUpperCase()}</span> : null}
      </div>
    </div>
  );
};

export default CustomAvatar;
