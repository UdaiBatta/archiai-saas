import { expect, test } from './fixtures'
import { expectAutosaved, field, openProject, selectRoom, undoButton } from './support'

/** Turning the model, side views with floor heights, and exact moves. */
test.describe('views and axes', () => {
  test.beforeEach(async ({ page, projectId }) => openProject(page, projectId))

  test('3D turns with a plain drag and with the cube; a side view edits the floor height', async ({ page }) => {
    await page.getByRole('button', { name: 'Axonometric' }).click()
    const cube = page.getByLabel('View direction').locator('[style*="matrix3d"]')
    const front = page.getByRole('button', { name: /^View from the front$/i })
    await expect(cube).toBeVisible()
    await page.waitForTimeout(1500) // the flight from Top to 3D
    const before = await cube.getAttribute('style')

    const box = (await page.locator('canvas').boundingBox())!
    const at = { x: box.x + 160, y: box.y + box.height * 0.65 }
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 140, at.y - 20, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => cube.getAttribute('style')).not.toBe(before)

    await front.dispatchEvent('click')
    const height = page.getByLabel('Floor height at Ground Floor in metres')
    await expect(height).toHaveValue('3')
    await height.fill('3.4')
    await height.press('Enter')
    await expect(page.getByText('+3.40')).toBeVisible()
    await expectAutosaved(page)
    await undoButton(page).click()
    await expect(height).toHaveValue('3')
  })

  test('arrow keys move the selection exactly, one undo step each', async ({ page }) => {
    await selectRoom(page, 'Kitchen')
    const x = async () => Number(await field(page, 'Position X').inputValue())
    const start = await x()
    await page.locator('body').press('ArrowRight')
    await expect.poll(x).toBeCloseTo(start + 0.1, 2)
    await page.locator('body').press('Shift+ArrowRight')
    await expect.poll(x).toBeCloseTo(start + 1.1, 2)
    await undoButton(page).click()
    await expect.poll(x).toBeCloseTo(start + 0.1, 2)
  })

  test('number fields change by dragging sideways, as one undo step', async ({ page }) => {
    await selectRoom(page, 'Kitchen')
    const width = field(page, 'Width')
    const start = Number(await width.inputValue())
    const box = (await width.boundingBox())!
    await page.mouse.move(box.x + 20, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x - 30, box.y + box.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect.poll(async () => Number(await width.inputValue())).toBeCloseTo(start - 1, 2)
    await undoButton(page).click()
    await expect.poll(async () => Number(await width.inputValue())).toBeCloseTo(start, 3)
  })
})
