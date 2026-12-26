import styles from './styles.module.scss'
import React, { useLayoutEffect, useRef, useState } from 'react'
import classNames from 'classnames'
import type { ContactTab } from '@deltachat-desktop/shared/contactTabs'
import { getLogger } from '@deltachat-desktop/shared/logger'

import Button from '../Button'
import { runtime } from '@deltachat-desktop/runtime-interface'
import { AppInTab, type AppTabState } from './appInTab'

const log = getLogger('ContactTabs')

// The iPhone's names and signs, in English there too
const TABS: { [tab in ContactTab]: { name: string; sign: string } } = {
  chat: {
    name: 'Chat',
    sign: 'M3 10.2C3 6.8 6 4 9.8 4s6.7 2.6 6.7 6-2.9 6.2-6.7 6.2c-.9 0-1.7-.1-2.5-.4L3.8 17l.9-2.9A5.8 5.8 0 0 1 3 10.2zM19.3 10.6A5 5 0 0 1 21 14.3c0 1.2-.4 2.2-1.1 3.1l.6 2.3-2.6-.8c-.6.2-1.3.3-2 .3-1.7 0-3.2-.7-4.2-1.8',
  },
  session: {
    name: 'Session',
    sign: 'M7 4h10a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4zM7.5 9.5l3 2.5-3 2.5M13 15h3.5',
  },
  guide: {
    name: 'Guide',
    sign: 'M11 3v18M8.5 21h5M11 5.5h6.5l3 2.75-3 2.75H5V5.5z',
  },
  artifacts: {
    name: 'Artifacts',
    sign: 'M10 7h8a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3zM4 15.5A3 3 0 0 1 3 13.3V7a3 3 0 0 1 3-3h8.5a3 3 0 0 1 2.5 1.3M7.3 17.5l4-4 3 2.8 2.2-2 4.2 3.7',
  },
}

/** fm: the row of a chat with an agent */
export function ContactTabsRow({
  tabs,
  current,
  onSelect,
}: {
  tabs: ContactTab[]
  current: ContactTab
  onSelect: (tab: ContactTab) => void
}) {
  // A click leaves the keys with the message box or the app; a row that is
  // walked through with the arrow keys is not needed for that.
  return (
    <div className={styles.contactTabs} role='tablist' data-no-drag-region>
      {tabs.map(tab => (
        <button
          key={tab}
          type='button'
          role='tab'
          aria-selected={tab === current}
          data-testid={`tab-${tab}`}
          className={classNames(styles.contactTab, {
            [styles.current]: tab === current,
          })}
          onClick={() => onSelect(tab)}
        >
          <svg width='17' height='17' viewBox='0 0 24 24' aria-hidden>
            <path d={TABS[tab].sign} />
          </svg>
          {TABS[tab].name}
        </button>
      ))}
    </div>
  )
}

/**
 * fm: the place of an agent's app over the chat, Session or Guide. Give it a
 * `key` with the app's message, so that a newer app takes the older one's
 * place. It stays when another tab is in front, and its app runs on.
 */
export function AppTab({
  accountId,
  chatId,
  tab,
  inFront,
  layer,
}: {
  accountId: number
  chatId: number
  tab: 'session' | 'guide'
  inFront: boolean
  layer: HTMLElement | null
}) {
  const placeRef = useRef<HTMLDivElement>(null)
  const appRef = useRef<AppInTab | null>(null)
  const [state, setState] = useState<AppTabState>('loading')
  /** counts how often it was asked to come again */
  const [opened, setOpened] = useState(0)

  useLayoutEffect(() => {
    if (!layer) {
      return
    }
    const app = new AppInTab(layer, accountId, chatId, tab, setState)
    appRef.current = app
    return () => {
      appRef.current = null
      app.leave()
    }
  }, [layer, accountId, chatId, tab, opened])

  useLayoutEffect(() => {
    const place = placeRef.current
    if (!place || !inFront) {
      appRef.current?.show(null)
      return
    }
    const lay = () => appRef.current?.show(place.getBoundingClientRect())
    lay()
    const observer = new ResizeObserver(lay)
    observer.observe(place)
    // its size stays when the list of chats is dragged by as much as the
    // window grows, or a row over it comes and one under it goes
    window.addEventListener('resize', lay)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', lay)
    }
  }, [inFront, layer, opened])

  const [starting, setStarting] = useState(false)
  const startGuide = async () => {
    setStarting(true)
    try {
      // once it is in the chat this page makes way for one with the guide
      await runtime.guideWebxdc(accountId, chatId, true)
    } catch (err) {
      log.error('the guide was not started', err)
    }
    setStarting(false)
  }

  return (
    <div
      ref={placeRef}
      className={styles.appTab}
      hidden={!inFront}
      role='tabpanel'
      data-testid={`page-${tab}`}
      data-state={state}
    >
      {state === 'none' && tab === 'session' && (
        <p>No session to show yet. Ask the agent for one.</p>
      )}
      {state === 'none' && tab === 'guide' && (
        <>
          <p>No guide in this chat yet.</p>
          <Button onClick={startGuide} disabled={starting}>
            Start the guide
          </Button>
        </>
      )}
      {state === 'window' && (
        <>
          <p>
            {tab === 'guide'
              ? 'The guide is open in its own window.'
              : 'The session view is open in its own window.'}
          </p>
          <Button onClick={() => setOpened(n => n + 1)}>Show it here</Button>
        </>
      )}
      {state === 'gone' && (
        <>
          <p>This page stopped.</p>
          <Button onClick={() => setOpened(n => n + 1)}>Open it again</Button>
        </>
      )}
    </div>
  )
}
