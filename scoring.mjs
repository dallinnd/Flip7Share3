// Pure scoring rules shared by the screen and the regression tests.
export function scoreHand(hand, edition = 'original') {
    if (hand.busted) return 0;
    const cards = Array.isArray(hand.usedCards) ? hand.usedCards : [];
    const bonuses = Array.isArray(hand.bonuses) ? hand.bonuses : [];
    const revenge = edition === 'revenge';
    const count = cards.length + (revenge && hand.lucky13 ? 1 : 0);
    const flip7 = count === 7;
    let sum = cards.reduce((a, b) => a + Number(b), 0) + (revenge && hand.lucky13 ? 13 : 0);
    if (revenge) {
        if (cards.includes(0) && !flip7) return 0;
        if (hand.divide2) sum = Math.floor(sum / 2);
        sum = Math.max(0, sum - bonuses.reduce((a, b) => a + Number(b), 0));
    } else {
        sum = sum * (hand.mult === 2 ? 2 : 1) + bonuses.reduce((a, b) => a + Number(b), 0);
    }
    return sum + (flip7 ? 15 : 0);
}
