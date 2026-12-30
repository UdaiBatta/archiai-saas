import '@testing-library/jest-dom/vitest'

// Cancelling an animation rejects its `finished` promise. Browsers mark that
// rejection as handled (Web Animations spec); happy-dom does not, so every
// animated component that unmounts mid-motion would fail the run.
const animate = Element.prototype.animate
if (animate) {
  Element.prototype.animate = function (...args) {
    const animation = animate.apply(this, args)
    animation.finished.catch(() => {})
    return animation
  }
}
