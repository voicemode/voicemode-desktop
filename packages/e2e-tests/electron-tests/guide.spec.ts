/**
 * The Guide button: the app carries the guide as a webxdc
 * (static/xdcs/guide.xdc) and opens it in a chat.
 *
 * Works offline, like webxdc.spec.ts: the profile is restored from a backup
 * and the guide is sent to a group without other members.
 */
import { test, expect, type Page } from '@playwright/test'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { DeltaChatElectron, attachLogsOnFailure } from '../electron-helper.js'
import { createDummyChat, getChat } from '../playwright-helper.js'

const fixturesPath = join(import.meta.dirname, '..', 'fixtures')

test.describe.configure({ mode: 'serial' })

let dc: DeltaChatElectron
let page: Page

test.beforeAll(async () => {
  dc = await DeltaChatElectron.launch({ name: 'guide' })
  page = dc.mainWindow

  await dc.mockOpenDialog([join(fixturesPath, 'dummy-account-backup.tar')])
  await page.getByRole('button', { name: 'I Already Have a Profile' }).click()
  await page.getByRole('button', { name: 'Restore from Backup' }).click()
  await expect(page.getByRole('button', { name: 'New Chat' })).toBeVisible()
})

test.afterEach(() => attachLogsOnFailure(dc))

test.afterAll(async () => {
  await attachLogsOnFailure(dc)
  await dc?.close()
})

function guideMessages() {
  return page
    .getByRole('list', { name: 'Messages' })
    .getByRole('listitem')
    .filter({ hasText: 'Guide Trail' })
}

function webxdcWindows() {
  return dc.app.windows().filter(w => w.url().startsWith('webxdc:'))
}

function headerGuideButton() {
  return page.getByRole('button', { name: 'Guide', exact: true })
}

/**
 * Opens the selected chat's guide N times in one tick, as the header's button
 * does in a chat with a bot; the answers are the ids of the guide's message.
 * The main window forbids eval, which page.evaluate() needs, so the page is
 * asked over the DevTools protocol.
 */
async function openGuide(times: number): Promise<number[]> {
  const cdp = await page.context().newCDPSession(page)
  const { result } = await cdp.send('Runtime.evaluate', {
    expression: `Promise.all(
      Array.from({ length: ${times} }, () =>
        window.runtime_api.invoke(
          'guide-webxdc',
          window.__selectedAccountId,
          window.__selectedChatId,
          true
        )
      )
    ).then(ids => ids.join(','))`,
    awaitPromise: true,
    returnByValue: true,
  })
  return String(result.value).split(',').map(Number)
}

/**
 * Puts a bot into the group NAME. A contact is a bot once a mail of it says so,
 * and none comes here offline, so the core's database is told.
 */
function addBotToGroup(name: string) {
  const accounts = join(dc.profileDir, 'accounts')
  const files = readdirSync(accounts, { recursive: true, encoding: 'utf-8' })
  const db = new DatabaseSync(
    join(accounts, files.find(file => file.endsWith('dc.db'))!)
  )
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO contacts (name, addr, origin, is_bot) VALUES ('Agent', 'agent@example.org', 67108864, 1)"
      )
      .run()
    const { changes } = db
      .prepare(
        'INSERT INTO chats_contacts (chat_id, contact_id, add_timestamp) SELECT id, ?, 1 FROM chats WHERE name = ?'
      )
      .run(lastInsertRowid, name)
    expect(changes).toBe(1)
  } finally {
    db.close()
  }
}

test('a chat with no agent and no guide is offered none', async () => {
  await createDummyChat(page, 'Guide group')
  await expect(page.locator('#three-dot-menu-button')).toBeVisible()
  await expect(guideMessages()).toHaveCount(0)
  await expect(headerGuideButton()).toHaveCount(0)
  await page.locator('#three-dot-menu-button').click()
  await expect(page.getByRole('menuitem').first()).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Guide' })).toHaveCount(0)
  await page.keyboard.press('Escape')
})

test('a chat that has the guide has a Guide button, which opens it', async () => {
  await openGuide(1)
  await expect(guideMessages()).toHaveCount(1)
  await headerGuideButton().click()

  const guideWindow = await dc.webxdcWindow()
  // the guide's page has no <title>: its own heading says it is up
  await expect(guideWindow.locator('#title')).toHaveText('GUIDE TRAIL')
})

test('opening the guide again sends nothing more', async () => {
  await headerGuideButton().click()
  // give a second send the time the first one took to show
  await page.waitForTimeout(2000)
  await expect(guideMessages()).toHaveCount(1)
  await expect.poll(() => webxdcWindows()).toHaveLength(1)
})

test('two opens at once in a chat with no guide send one guide', async () => {
  await createDummyChat(page, 'Guide group 2')
  await expect(guideMessages()).toHaveCount(0)

  // as two quick clicks would be
  const [first, second] = await openGuide(2)
  expect(first).toBeGreaterThan(0)
  // both opens name the same message
  expect(second).toBe(first)

  await expect(guideMessages()).not.toHaveCount(0)
  // give a second send the time the first one took to show
  await page.waitForTimeout(2000)
  await expect(guideMessages()).toHaveCount(1)
})

test('a group with an agent has a Guide button before it has a guide', async () => {
  await createDummyChat(page, 'Agent group')
  await expect(headerGuideButton()).toHaveCount(0)
  addBotToGroup('Agent group')

  // from a chat with no button, so that the one we see is the group's
  await createDummyChat(page, 'People group')
  await expect(headerGuideButton()).toHaveCount(0)
  await getChat(page, 'Agent group').click()
  await expect(headerGuideButton()).toBeVisible()
  await expect(guideMessages()).toHaveCount(0)
})
