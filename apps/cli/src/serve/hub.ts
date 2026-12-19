/** Run the hub service through the packaged command. */
export async function serveHub(): Promise<void> {
  const { main } = await import('@clara/hub-server/main')
  await main(['serve'])
}
