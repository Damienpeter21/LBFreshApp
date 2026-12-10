// src/components/common/StatusModal.tsx
import React from 'react';
import { AlertDialog, AlertDialogOptions, AlertDialogType } from './AlertDialog';

export type StatusModalType = AlertDialogType;
export type StatusModalOptions = AlertDialogOptions;

interface StatusModalProps {
  visible: boolean;
  options: StatusModalOptions | null;
  onClose: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({ visible, options, onClose }) => {
  return <AlertDialog visible={visible} options={options} onClose={onClose} />;
};
