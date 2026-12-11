import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

export type ForgotPasswordStep = 1 | 2 | 3;

interface ForgotPasswordState {
  step: ForgotPasswordStep;
  email: string;
  otpSent: boolean;
  resetToken: string | null;
  otpRequestedAt: number | null;
}

interface ForgotPasswordContextType extends ForgotPasswordState {
  canAccessOtpStep: boolean;
  canAccessResetStep: boolean;
  markOtpSent: (verifiedEmail: string) => void;
  markOtpVerified: (token: string) => void;
  returnToEmailStep: () => void;
  clearSensitiveCredentials: () => void;
  resetFlow: () => void;
}

const INITIAL_STATE: ForgotPasswordState = {
  step: 1,
  email: '',
  otpSent: false,
  resetToken: null,
  otpRequestedAt: null,
};

const ForgotPasswordContext = createContext<ForgotPasswordContextType | undefined>(undefined);

/**
 * In-memory state coordinator for the three-step Forgot Password flow.
 * Keeps email, step progression, and temporary reset_token strictly in memory
 * (never in AsyncStorage, URL params, or logs).
 */
export const ForgotPasswordProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<ForgotPasswordState>(INITIAL_STATE);

  const markOtpSent = useCallback((verifiedEmail: string) => {
    const cleanEmail = verifiedEmail.trim().toLowerCase();
    setState({
      step: 2,
      email: cleanEmail,
      otpSent: true,
      resetToken: null,
      otpRequestedAt: Date.now(),
    });
  }, []);

  const markOtpVerified = useCallback((token: string) => {
    const cleanToken = token.trim();
    if (!cleanToken) return;
    setState(prev => {
      if (!prev.email || !prev.otpSent) {
        return prev;
      }
      return {
        ...prev,
        step: 3,
        resetToken: cleanToken,
      };
    });
  }, []);

  const returnToEmailStep = useCallback(() => {
    setState(prev => ({
      step: 1,
      email: prev.email,
      otpSent: false,
      resetToken: null,
      otpRequestedAt: null,
    }));
  }, []);

  const clearSensitiveCredentials = useCallback(() => {
    setState(prev => ({
      ...prev,
      otpSent: false,
      resetToken: null,
      otpRequestedAt: null,
    }));
  }, []);

  const resetFlow = useCallback(() => {
    setState(INITIAL_STATE);
  }, []);

  const value = useMemo<ForgotPasswordContextType>(
    () => ({
      ...state,
      canAccessOtpStep: Boolean(state.email && state.otpSent),
      canAccessResetStep: Boolean(state.email && state.otpSent && state.resetToken),
      markOtpSent,
      markOtpVerified,
      returnToEmailStep,
      clearSensitiveCredentials,
      resetFlow,
    }),
    [state, markOtpSent, markOtpVerified, returnToEmailStep, clearSensitiveCredentials, resetFlow],
  );

  return (
    <ForgotPasswordContext.Provider value={value}>
      {children}
    </ForgotPasswordContext.Provider>
  );
};

export const useForgotPasswordFlow = (): ForgotPasswordContextType => {
  const ctx = useContext(ForgotPasswordContext);
  if (!ctx) {
    throw new Error('useForgotPasswordFlow must be used within a ForgotPasswordProvider');
  }
  return ctx;
};
