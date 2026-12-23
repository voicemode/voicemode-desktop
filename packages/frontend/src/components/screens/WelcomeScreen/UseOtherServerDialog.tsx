import React, { useContext } from 'react'

import Button from '../../Button'
import Dialog, { DialogBody, DialogContent, DialogHeader } from '../../Dialog'

import useDialog from '../../../hooks/dialog/useDialog'
import useTranslationFunction from '../../../hooks/useTranslationFunction'
import { ScreenContext } from '../../../contexts/ScreenContext'
import { Screens } from '../../../ScreenController'

import styles from './styles.module.scss'

import type { DialogProps } from '../../../contexts/DialogContext'
import QrCodeScanner from '../../dialogs/QrCodeScanner'
import { SCAN_CONTEXT_TYPE } from '../../../hooks/useProcessQr'

export default function UseOtherServerDialog({ onClose }: DialogProps) {
  const tx = useTranslationFunction()
  const { changeScreen } = useContext(ScreenContext)
  const { openDialog } = useDialog()

  const onClickLogin = () => {
    onClose()
    changeScreen(Screens.Login)
  }

  const onScanQRCode = () => {
    onClose()
    openDialog(QrCodeScanner, { scanContext: SCAN_CONTEXT_TYPE.OTHER_SERVER })
  }

  return (
    <Dialog onClose={onClose}>
      <DialogHeader
        title={tx('instant_onboarding_show_more_instances')}
        onClose={onClose}
      />
      <DialogBody>
        <DialogContent>
          {/* fm: no button to Delta's list of servers */}
          <Button
            className={styles.welcomeScreenButton}
            onClick={onClickLogin}
            data-testid='manual-email-login'
          >
            {tx('manual_account_setup_option')}
          </Button>
          <Button
            className={styles.welcomeScreenButton}
            onClick={onScanQRCode}
            data-testid='scan-qr-login'
          >
            {tx('scan_invitation_code')}
          </Button>
          <br /> {/* space after buttons */}
        </DialogContent>
      </DialogBody>
    </Dialog>
  )
}
