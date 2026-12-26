import { View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

import { useThemeColor } from '../../utils/use-theme-color';

const ILLUSTRATION_WIDTHS = { page: 224, section: 176, panel: 120 };

type Palette = {
  brand: string;
  outline: string;
  surface: string;
  white: string;
};

// Matisse Studio mark (an "M" with a dot) in the 300-unit box the illustrations place it in.
const BRAND_MARK =
  'M60,250 L60,72 Q60,48 82,56 L150,140 L218,56 Q240,48 240,72 L240,250 L200,250 L200,126 L150,186 L100,126 L100,250 Z';
const BRAND_DOT = 'M150,30 a20,20 0 1,0 0.1,0 Z';

function Connection({ brand, outline, surface, white }: Palette) {
  return (
    <>
      <Path
        d="M187 87c19-3 33 7 33 23 0 17-13 30-30 30-12 0-20-7-20-17"
        stroke={outline}
        strokeWidth={6}
      />
      <G transform="rotate(-9 86 88)">
        <Rect x={40} y={42} width={91} height={91} rx={31} fill={surface} stroke={outline} />
        <Path
          d={BRAND_MARK}
          fill={brand}
          fillOpacity={0.34}
          transform="translate(36 15) scale(.5)"
        />
        <Rect x={81} y={85} width={4} height={10} rx={2} fill={outline} />
        <Rect x={91} y={85} width={4} height={10} rx={2} fill={outline} />
      </G>
      <G transform="rotate(-10 164 92)">
        <Path d="M139 85h16m-16 15h16" stroke={outline} strokeWidth={4} />
        <Rect x={149} y={76} width={44} height={31} rx={13} fill={brand} />
        <Path d="M176 87h6" stroke={white} strokeWidth={2.4} />
      </G>
    </>
  );
}

function Creation({ brand, outline, surface }: Palette) {
  return (
    <>
      <G transform="rotate(-8 116 93)">
        <Rect
          x={57}
          y={44}
          width={118}
          height={98}
          rx={20}
          fill={brand}
          fillOpacity={0.13}
          stroke={outline}
        />
        <Rect x={64} y={51} width={104} height={84} rx={15} fill={surface} />
        <Path
          d="M86 100c0-13 10-23 23-23 12 0 17 9 12 16-3 5-10 8-10 14 0 6 6 11 13 11 11 0 21-9 21-21"
          stroke={brand}
          strokeWidth={9}
        />
      </G>
      <G transform="rotate(31 190 96)">
        <Rect
          x={183}
          y={55}
          width={14}
          height={68}
          rx={7}
          fill={brand}
          fillOpacity={0.34}
          stroke={outline}
        />
        <Path d="M183 111h14v9c0 4-4 11-6 14a1.2 1.2 0 0 1-2 0c-2-3-6-10-6-14Z" fill={brand} />
      </G>
    </>
  );
}

function Collection({ brand, outline, surface }: Palette) {
  return (
    <>
      <Path
        d="M55 72a16 16 0 0 1 16-16h31a13 13 0 0 1 10 5l9 10h61a17 17 0 0 1 17 17v46H55Z"
        fill={brand}
        fillOpacity={0.13}
        stroke={outline}
      />
      <Path
        d="M64 84h132a13 13 0 0 1 12.7 15.7l-7.5 32.7a18 18 0 0 1-17.6 14.1H76.4a18 18 0 0 1-17.6-14.1l-7.5-32.7A13 13 0 0 1 64 84Z"
        fill={surface}
        stroke={outline}
      />
      <G fill={brand} transform="translate(102 89) scale(.185)">
        <Path d={BRAND_MARK} />
        <Path d={BRAND_DOT} />
      </G>
    </>
  );
}

function Search({ brand, outline, surface }: Palette) {
  return (
    <>
      <G transform="rotate(-10 99 93)" stroke={outline}>
        <Rect x={63} y={46} width={75} height={95} rx={13} fill={surface} />
        <Path d="M80 66h28M80 76h37" strokeWidth={2} />
      </G>
      <Path d="m165 115 32 25a9 9 0 1 1-11 14l-29-24Z" fill={brand} />
      <Circle cx={138} cy={92} r={41} fill={surface} stroke={outline} />
      <Circle cx={138} cy={92} r={40} fill={brand} fillOpacity={0.13} />
      <Circle cx={138} cy={92} r={32} fill={surface} />
      <Path d="M115 92a23 23 0 0 1 23-23" stroke={brand} strokeOpacity={0.34} strokeWidth={6} />
    </>
  );
}

function Trash({ brand, outline, surface }: Palette) {
  return (
    <>
      <Ellipse cx={130} cy={82} rx={51} ry={10} fill={brand} fillOpacity={0.34} stroke={outline} />
      <Path
        d="M79 82c9 6 28 10 51 10s42-4 51-10l-7 50a20 20 0 0 1-20 17h-48a20 20 0 0 1-20-17Z"
        fill={surface}
        stroke={outline}
      />
      <Path d={BRAND_MARK} fill={brand} transform="translate(105 83) scale(.23)" />
      <G transform="rotate(-11 124 60)" stroke={outline}>
        <Path d="M113 53v-4a5 5 0 0 1 5-5h12a5 5 0 0 1 5 5v4" strokeWidth={2.5} />
        <Rect x={73} y={53} width={102} height={14} rx={7} fill={surface} />
        <Rect
          x={73}
          y={53}
          width={102}
          height={14}
          rx={7}
          fill={brand}
          fillOpacity={0.13}
          stroke="none"
        />
      </G>
    </>
  );
}

const SCENES = {
  connection: Connection,
  creation: Creation,
  collection: Collection,
  search: Search,
  trash: Trash,
};

export type EmptyIllustrationProps = {
  scene: keyof typeof SCENES;
  size?: keyof typeof ILLUSTRATION_WIDTHS;
};

/** Decorative Cherry artwork. */
export function EmptyIllustration({ scene, size = 'page' }: EmptyIllustrationProps) {
  const [brand, outline, surface, white] = useThemeColor([
    'brand',
    'foreground-tertiary',
    'card',
    'constant-white',
  ]);
  const Scene = SCENES[scene];

  return (
    <View
      className="max-w-full"
      pointerEvents="none"
      style={{ aspectRatio: 260 / 190, width: ILLUSTRATION_WIDTHS[size] }}
    >
      <Svg
        accessibilityElementsHidden
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        fill="none"
        height="100%"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.8}
        viewBox="0 0 260 190"
        width="100%"
      >
        <Scene brand={brand} outline={outline} surface={surface} white={white} />
      </Svg>
    </View>
  );
}
