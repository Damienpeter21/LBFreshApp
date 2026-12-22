import React from 'react';
import { StyleSheet, View, ViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';

export interface AppContainerProps extends ViewProps {
  children: React.ReactNode;
  safeTop?: boolean;
  safeBottom?: boolean;
}

export const AppContainer: React.FC<AppContainerProps> = ({
  children,
  safeTop = true,
  safeBottom = true,
  style,
  ...props
}) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const paddingTop = safeTop ? insets.top : 0;
  const paddingBottom = safeBottom ? insets.bottom : 0;

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          paddingTop,
          paddingBottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
        style,
      ]}
      {...props}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
