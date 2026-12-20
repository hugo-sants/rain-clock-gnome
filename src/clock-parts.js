export const PART_COLORS = {
    'weekday-color': 'Day of the week',
    'day-color': 'Day of the month',
    'month-color': 'Month',
    'year-color': 'Year',
    'hour-color': 'Hour',
    'minute-color': 'Minute',
};

const DAYS = [
    'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY',
    'THURSDAY', 'FRIDAY', 'SATURDAY',
];

const MONTHS = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

function twoDigits(number) {
    return String(number).padStart(2, '0');
}

export function formatClock(now, settings, timeChar) {
    const part = (key, value) => {
        const color = settings.get_string(key);
        return /^#[0-9a-f]{6}$/i.test(color)
            ? `<span foreground="${color}">${value}</span>`
            : String(value);
    };

    const style = settings.get_string('style');
    const summit = style === 'summit';
    const meenimal = style === 'meenimal';
    const numeric = !meenimal && settings.get_string('date-format') === 'numeric';
    const weekdayName = DAYS[now.getDay()];
    const weekday = part('weekday-color', summit ? weekdayName.slice(0, 3) : weekdayName);
    const day = part('day-color', meenimal ? now.getDate() : twoDigits(now.getDate()));
    const monthName = MONTHS[now.getMonth()];
    const monthText = style === 'mond' ? monthName.slice(0, 3) : monthName;
    const month = part('month-color', numeric ? twoDigits(now.getMonth() + 1) : monthText);
    const year = part('year-color', now.getFullYear());
    const dateParts = meenimal ? [month, day] : [day, month];
    if (style === 'mond' || numeric)
        dateParts.push(year);

    const hours = now.getHours();
    const use24h = meenimal || settings.get_boolean('use-24h');
    const hour = part('hour-color', twoDigits(use24h ? hours : hours % 12 || 12));
    const minute = part('minute-color', twoDigits(now.getMinutes()));
    const period = use24h ? '' : hours < 12 ? ' AM' : ' PM';
    const time = `${hour}:${minute}${period}`;

    return {
        weekday,
        date: dateParts.join(numeric ? '.' : ' '),
        time: style === 'mond' ? `${timeChar} ${time} ${timeChar}` : time,
        hour,
        minute,
        hours,
    };
}
