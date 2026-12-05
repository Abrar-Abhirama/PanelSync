// Alerts for the admin. Telegram when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set, else the log only.
export async function notify(text) {
    console.warn(`[notify] ${text}`);
    const { TELEGRAM_BOT_TOKEN: bot, TELEGRAM_CHAT_ID: chat } = process.env;
    if (!bot || !chat) return;
    try {
        const r = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chat, text: `Comicly: ${text}`.slice(0, 4000) }),
            signal: AbortSignal.timeout(10_000),
        });
        if (!r.ok) console.warn(`[notify] Telegram answered ${r.status}`);
    } catch (e) {
        console.warn(`[notify] Telegram failed: ${e.message}`); // an alert must never break scraping
    }
}
