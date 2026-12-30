import { expect, test } from './fixtures'
import { expectAutosaved, field, openProject, planObjects, undoButton } from './support'

/** What a computer without a graphics card gets: the same plan, editable, with no 3D engine downloaded. */
test('light plan: drag a room without 3D, autosave, reload', async ({ page, projectId }) => {
  await page.addInitScript(() => {
    const { id } = JSON.parse(localStorage.getItem('user')!)
    localStorage.setItem(`archiai:prefs:${id}`, JSON.stringify({ lightDrawing: true }))
  })
  const scripts: string[] = []
  page.on('request', (request) => scripts.push(request.url()))
  await openProject(page, projectId)
  await expect(page.getByTestId('light-plan')).toBeVisible()
  expect(scripts.filter((url) => /three|Canvas3D/.test(url)), '3D downloads').toEqual([])

  const room = page.getByTestId('light-object-r1')
  const centre = async () => {
    const box = (await room.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const from = await centre()
  await page.mouse.click(from.x, from.y + 20)
  await expect(field(page, 'Position X')).toBeAttached() // under "Advanced properties"
  const start = Number(await field(page, 'Position X').inputValue())
  await page.mouse.move(from.x, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 })
  await page.mouse.move(from.x + 90, from.y + 20, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Number(await field(page, 'Position X').inputValue())).not.toBe(start)
  await undoButton(page).click()
  await expect.poll(async () => Number(await field(page, 'Position X').inputValue())).toBe(start)
  await page.getByRole('button', { name: /^Redo/ }).click()

  await expectAutosaved(page)
  const edited = await planObjects(page)
  await page.screenshot({ path: 'test-results/light-plan.png' })
  await page.reload()
  await page.getByTestId('plan-object-r1').first().waitFor({ state: 'attached' })
  expect(await planObjects(page)).toEqual(edited)
})
