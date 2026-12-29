// Helper for the unified in-workbench confirm dialog (#dlg-f7-confirm).
// Playwright locators pierce open shadow DOM, so direct id locators work.

export async function acceptWorkbenchConfirm(page, { cancel = false, timeout = 6000 } = {}) {
  const dlg = page.locator('#dlg-f7-confirm');
  await page.waitForFunction(() => {
    const d = document.getElementById('dlg-f7-confirm') || document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('#dlg-f7-confirm');
    return !!(d && d.open);
  }, null, { timeout });
  const info = await page.evaluate(() => {
    const d = document.getElementById('dlg-f7-confirm') || document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('#dlg-f7-confirm');
    return {
      title: d.querySelector('#f7-confirm-title').textContent,
      body: d.querySelector('#f7-confirm-body').textContent,
      ok: d.querySelector('#f7-confirm-ok').textContent,
      cancel: d.querySelector('#f7-confirm-cancel').textContent
    };
  });
  await page.locator(cancel ? '#f7-confirm-cancel' : '#f7-confirm-ok').click();
  await page.waitForFunction(() => {
    const d = document.getElementById('dlg-f7-confirm') || document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('#dlg-f7-confirm');
    return !(d && d.open);
  }, null, { timeout });
  return info;
}

export async function acceptIfWorkbenchConfirm(page, timeout = 900) {
  try {
    await page.waitForFunction(() => {
      const d = document.getElementById('dlg-f7-confirm') || document.querySelector('[data-dsh-video-workbench]')?.shadowRoot?.querySelector('#dlg-f7-confirm');
      return !!(d && d.open);
    }, null, { timeout });
  } catch {
    return null;
  }
  return acceptWorkbenchConfirm(page);
}
