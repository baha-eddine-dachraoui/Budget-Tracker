import React from 'react';
import { Text, type TextProps } from 'react-native';

/**
 * Enforces LTR directional isolation (Unicode LRI/PDI + writingDirection: 'ltr')
 * so signed amounts (-10.500 TND) and @project handles never invert in Arabic RTL mode.
 */
export function LtrToken({ children, style, ...rest }: TextProps) {
  return (
    <Text
      {...rest}
      style={[
        { writingDirection: 'ltr', fontVariant: ['tabular-nums'] },
        style,
      ]}
    >
      {'\u2066'}
      {children}
      {'\u2069'}
    </Text>
  );
}
