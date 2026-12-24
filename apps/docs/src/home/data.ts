/** What the tools of the home page answer: made up, and the same wherever the scene plays. */

/** Tomorrow at this hour, in the reader's own time. */
export function tomorrowAt(hour: number): string {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    date.setHours(hour, 0, 0, 0);
    return date.toISOString();
}

export function weather(): Record<string, unknown> {
    const nine = Date.parse(tomorrowAt(9));
    return {
        location: 'Brennick',
        condition: 'partly-cloudy',
        temperature: 12,
        feelsLike: 9,
        high: 13,
        low: 7,
        humidity: 74,
        wind: { speed: 19, direction: 250 },
        precipitation: 10,
        hourly: [12, 12, 13, 13, 12, 11, 10, 9].map((temperature, i) => ({
            time: new Date(nine + i * 3_600_000).toISOString(),
            temperature,
            condition: i > 4 ? 'rain' : 'partly-cloudy',
            precipitation: i > 4 ? 70 : 10,
        })),
    };
}

export function place(): Record<string, unknown> {
    return {
        name: 'The Pier Café',
        category: 'Fish',
        types: ['restaurant'],
        rating: 4.7,
        reviewCount: 1284,
        priceLevel: 2,
        address: '2 Pier Road',
        distance: 220,
        hours: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '00:00', close: '23:59' })),
        tags: ['Terrace'],
    };
}
