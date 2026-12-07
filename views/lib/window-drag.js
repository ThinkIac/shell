import { isHostedByDesktop } from './desktop-host.js';

const START_DISTANCE = 7;
const VERTICAL_ACTION_DISTANCE = 42;

export function reorderTabsByPointer(node, options) {
    let gesture;
    let suppressClick = false;

    function start(event) {
        suppressClick = false;
        if (gesture || options.enabled === false || event.ctrlKey || event.button !== 0 || node.matches(':disabled')) return;
        const control = event.target.closest('button, input, a, [role="button"], [contenteditable]');
        if (control && control !== node) return;
        if (!isHostedByDesktop(window)) return;

        gesture = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            bounds: node.getBoundingClientRect(),
            options,
        };
        node.setPointerCapture(event.pointerId);
        window.addEventListener('keydown', escape);
        window.addEventListener('blur', cancel);
    }

    function createPreview(bounds) {
        const preview = node.cloneNode(true);
        preview.inert = true;
        preview.setAttribute('aria-hidden', 'true');
        preview.removeAttribute('id');
        const computed = getComputedStyle(node);
        Object.assign(preview.style, {
            position: 'fixed', inset: '0 auto auto 0', margin: '0',
            width: `${bounds.width}px`, height: `${bounds.height}px`,
            boxSizing: 'border-box', pointerEvents: 'none', zIndex: '2147483647',
            color: computed.color, opacity: '.88', overflow: 'hidden',
            font: computed.font, transition: 'none',
            background: computed.getPropertyValue('--tk-surface') || computed.getPropertyValue('--rail-bg'),
            border: `1px solid ${computed.getPropertyValue('--tk-border') || computed.getPropertyValue('--rail-border')}`,
            borderRadius: computed.borderRadius,
        });
        document.body.append(preview);
        return preview;
    }

    function move(event) {
        const drag = gesture;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.preview && Math.hypot(dx, dy) < START_DISTANCE) return;
        if (event.type === 'pointermove') event.preventDefault();

        suppressClick = true;
        if (!drag.preview) {
            drag.preview = createPreview(drag.bounds);
            node.setAttribute('data-window-dragging', '');
            if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                drag.preview.animate([{ opacity: .4, scale: .97 }, { opacity: .88, scale: 1 }], { duration: 200, easing: 'ease-out' });
            }
        }
        const left = drag.bounds.left + dx;
        const top = drag.bounds.top + dy;
        drag.preview.style.transform = `translate3d(${left}px, ${top}px, 0)`;

        const vertical = Math.abs(dy) > Math.abs(dx) * 1.15 && Math.abs(dy) >= VERTICAL_ACTION_DISTANCE;
        drag.action = vertical ? (dy < 0 ? 'close' : 'detach') : null;
        drag.preview.dataset.windowDragAction = drag.action || '';

        if (!drag.action) drag.options.onMove?.(event);
    }

    function finish(event, drop = false) {
        const drag = gesture;
        if (!drag || (event?.pointerId != null && event.pointerId !== drag.pointerId)) return;
        gesture = null;
        drag.preview?.remove();
        node.removeAttribute('data-window-dragging');
        window.removeEventListener('keydown', escape);
        window.removeEventListener('blur', cancel);
        if (drop && drag.preview) {
            if (drag.action === 'close') drag.options.onClose?.(event);
            else if (drag.action === 'detach') drag.options.onDetach?.(event);
            else drag.options.onDrop?.(event);
        }
        drag.options.onEnd?.();
        if (node.hasPointerCapture(drag.pointerId)) node.releasePointerCapture(drag.pointerId);
    }

    function end(event) {
        finish(event, true);
    }
    function cancel(event) { finish(event); }
    function escape(event) { if (event.key === 'Escape') finish(); }
    function click(event) {
        if (!suppressClick || event.detail === 0) return;
        suppressClick = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }
    function preventNative(event) { if (gesture) event.preventDefault(); }

    node.addEventListener('pointerdown', start);
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', end, true);
    node.addEventListener('pointercancel', cancel);
    node.addEventListener('lostpointercapture', cancel);
    node.addEventListener('click', click, true);
    node.addEventListener('dragstart', preventNative, true);
    return {
        update(next) { options = next; },
        destroy() {
            finish();
            node.removeEventListener('pointerdown', start);
            node.removeEventListener('pointermove', move);
            node.removeEventListener('pointerup', end, true);
            node.removeEventListener('pointercancel', cancel);
            node.removeEventListener('lostpointercapture', cancel);
            node.removeEventListener('click', click, true);
            node.removeEventListener('dragstart', preventNative, true);
        },
    };
}
