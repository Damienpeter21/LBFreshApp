import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { ForgotPasswordProvider } from '../modules/auth/context/ForgotPasswordContext';
import { useAuth } from '../modules/auth/hooks/useAuth';
import {
  ForgotPasswordOtpScreen,
  ForgotPasswordScreen,
  LoginScreen,
  RegisterScreen,
  ResetPasswordScreen,
} from '../modules/auth/screens';
import { AuthScreenProps, AuthStackParamList } from './types';

const Stack = createStackNavigator<AuthStackParamList>();

interface AuthNavigatorProps {
  onFinishAuth?: (redirectTo?: string) => void;
  onClose?: () => void;
}

export const AuthNavigator: React.FC<AuthNavigatorProps> = ({
  onFinishAuth,
  onClose,
}) => {
  const { clearError } = useAuth();

  return (
    <ForgotPasswordProvider>
      <Stack.Navigator
        initialRouteName="Login"
        screenOptions={{
          headerShown: false,
          cardStyle: { backgroundColor: '#F8F9FA' },
        }}
        screenListeners={{
          focus: () => {
            clearError();
          },
          blur: () => {
            clearError();
          },
        }}
      >
      <Stack.Screen name="Login">
        {(props: AuthScreenProps<'Login'>) => (
          <LoginScreen
            onNavigateToRegister={() =>
              props.navigation.navigate('Register', props.route.params)
            }
            onNavigateToForgotPassword={() =>
              props.navigation.navigate('ForgotPassword')
            }
            onLoginSuccess={() => {
              if (onFinishAuth) {
                onFinishAuth(props.route.params?.redirectTo);
              } else if (props.navigation.canGoBack()) {
                props.navigation.goBack();
              }
            }}
            onBack={onClose || (props.navigation.canGoBack() ? () => props.navigation.goBack() : undefined)}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="Register">
        {(props: AuthScreenProps<'Register'>) => (
          <RegisterScreen
            onNavigateToLogin={() =>
              props.navigation.navigate('Login', props.route.params)
            }
            onRegisterSuccess={() => {
              if (onFinishAuth) {
                onFinishAuth(props.route.params?.redirectTo);
              } else if (props.navigation.canGoBack()) {
                props.navigation.goBack();
              }
            }}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="ForgotPassword">
        {(props: AuthScreenProps<'ForgotPassword'>) => (
          <ForgotPasswordScreen
            onNavigateToLogin={() => props.navigation.navigate('Login')}
            onNavigateToVerifyOtp={() => props.navigation.navigate('ForgotPasswordOtp')}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="ForgotPasswordOtp">
        {(props: AuthScreenProps<'ForgotPasswordOtp'>) => (
          <ForgotPasswordOtpScreen
            onRequireEmailStep={() => props.navigation.replace('ForgotPassword')}
            onChangeEmail={() => props.navigation.navigate('ForgotPassword')}
            onNavigateToResetPassword={() => props.navigation.navigate('ResetPassword')}
          />
        )}
      </Stack.Screen>

      <Stack.Screen name="ResetPassword">
        {(props: AuthScreenProps<'ResetPassword'>) => (
          <ResetPasswordScreen
            onRequireEmailStep={() => props.navigation.replace('ForgotPassword')}
            onNavigateBackToOtp={() => props.navigation.navigate('ForgotPasswordOtp')}
            onGoToLogin={() =>
              props.navigation.reset({
                index: 0,
                routes: [{ name: 'Login' }],
              })
            }
          />
        )}
      </Stack.Screen>
      </Stack.Navigator>
    </ForgotPasswordProvider>
  );
};
