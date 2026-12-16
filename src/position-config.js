export const POSITION_OPTIONS = [
    { id: 'top-left', name: 'Top left' },
    { id: 'top', name: 'Top' },
    { id: 'top-right', name: 'Top right' },
    { id: 'left', name: 'Left' },
    { id: 'center', name: 'Center' },
    { id: 'right', name: 'Right' },
    { id: 'bottom-left', name: 'Bottom left' },
    { id: 'bottom', name: 'Bottom' },
    { id: 'bottom-right', name: 'Bottom right' },
];

export const POSITION_DEFAULTS = {
    'margin-x': 60,
    'margin-y': 80,
    'offset-x': 0,
    'offset-y': 0,
};

export const POSITION_STEP = 10;

const POSITION_ANCHORS = {
    'top-left': { horizontal: 'left', vertical: 'top' },
    top: { horizontal: 'center', vertical: 'top' },
    'top-right': { horizontal: 'right', vertical: 'top' },
    left: { horizontal: 'left', vertical: 'center' },
    center: { horizontal: 'center', vertical: 'center' },
    right: { horizontal: 'right', vertical: 'center' },
    'bottom-left': { horizontal: 'left', vertical: 'bottom' },
    bottom: { horizontal: 'center', vertical: 'bottom' },
    'bottom-right': { horizontal: 'right', vertical: 'bottom' },
};

export function getPositionMovement(position, direction) {
    const anchors = POSITION_ANCHORS[position];

    if (!anchors)
        return null;

    const isHorizontal = direction === 'left' || direction === 'right';

    if (!isHorizontal && direction !== 'up' && direction !== 'down')
        return null;

    const anchor = anchors[isHorizontal ? 'horizontal' : 'vertical'];

    if (anchor === 'center') {
        const key = isHorizontal ? 'offset-x' : 'offset-y';
        const delta = direction === 'left' || direction === 'up' ? -1 : 1;

        return { key, delta };
    }

    const key = isHorizontal ? 'margin-x' : 'margin-y';
    const movesInward = isHorizontal
        ? (anchor === 'left' ? direction === 'right' : direction === 'left')
        : (anchor === 'top' ? direction === 'down' : direction === 'up');

    return { key, delta: movesInward ? 1 : -1 };
}
