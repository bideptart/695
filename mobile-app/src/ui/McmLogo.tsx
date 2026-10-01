import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Svg, {Rect} from 'react-native-svg';
import {colors, logoBars} from './theme';

/* ---------------------------------------------------------------------------
   The MCM mark: the rising bars, then the letters.

   Drawn rather than imported. The console's `Logo.svg` is a 520 KB PNG wrapped
   in an SVG shell — fine for a web page that loads once, wasteful in an app
   binary, and blurry when scaled down to the size a phone needs it.

   The words "My Country Mobile" are deliberately NOT here. The mark carries the
   identity; spelling it out underneath is a website header, not an app.
   --------------------------------------------------------------------------- */

interface Props {
  /* Height of the bars. The wordmark is scaled from it, so one number
     controls the whole lockup. */
  size?: number;
  /* Mark only, no letters — for a navigation bar, where the letters would
     crowd everything else out. */
  markOnly?: boolean;
  tone?: 'ink' | 'onAccent';
}

export default function McmLogo({size = 34, markOnly = false, tone = 'ink'}: Props) {
  const barW = size * 0.26;
  const gap = size * 0.12;
  const totalW = barW * 3 + gap * 2;
  const letters = size * 1.02;
  const ink = tone === 'onAccent' ? colors.onAccent : colors.text;

  return (
    <View style={styles.row} accessibilityRole="image" accessibilityLabel="MCM">
      <Svg width={totalW} height={size} viewBox={`0 0 ${totalW} ${size}`}>
        {/* Three bars, each taller and more saturated than the last — the
            climb is the whole idea of the mark, so the heights are set as
            fractions rather than eyeballed pixel values. */}
        {[0.42, 0.72, 1].map((h, i) => (
          <Rect
            key={i}
            x={i * (barW + gap)}
            y={size * (1 - h)}
            width={barW}
            height={size * h}
            fill={logoBars[i]}
          />
        ))}
      </Svg>
      {markOnly ? null : (
        <Text
          style={[
            styles.word,
            {fontSize: letters, marginLeft: size * 0.24, color: ink},
          ]}>
          MCM
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'flex-end'},
  word: {
    fontWeight: '900',
    /* The printed mark sets the letters tight against each other. The default
       tracking reads as three initials rather than one word. */
    letterSpacing: -1.2,
    /* Pulls the optical baseline of a heavy face down onto the bars' baseline;
       without it the letters float. */
    marginBottom: -2,
    includeFontPadding: false,
  },
});
