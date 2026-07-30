import { render, act } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SplashScreenOverlay } from '@/components/SplashScreenOverlay';

/**
 * The in-app splash overlay is what gives Android (and iOS) the full-bleed
 * splash the OS-level Android 12+ splash cannot: a full-screen image shown
 * during the load window. These guard the two things that make it "screen
 * filling" rather than a centred logo — cover resize + edge-to-edge fill —
 * and that it removes itself once the app is ready.
 */
describe('SplashScreenOverlay', () => {
  it('renders the splash image with cover so it fills the screen, not letterboxed', () => {
    const { getByTestId } = render(
      <SplashScreenOverlay active onHidden={() => {}} />,
    );
    expect(getByTestId('splash-overlay-image').props.resizeMode).toBe('cover');
  });

  it('covers the whole screen edge-to-edge (absolute-fill container)', () => {
    const { getByTestId } = render(
      <SplashScreenOverlay active onHidden={() => {}} />,
    );
    const style = StyleSheet.flatten(getByTestId('splash-overlay').props.style);
    expect(style).toMatchObject({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 });
  });

  it('sizes the image by its container (flex fill) rather than absolute insets, so Android does not over-zoom', () => {
    const { getByTestId } = render(
      <SplashScreenOverlay active onHidden={() => {}} />,
    );
    const style = StyleSheet.flatten(getByTestId('splash-overlay-image').props.style);
    expect(style).toMatchObject({ flex: 1, width: '100%', height: '100%' });
    expect(style.position).not.toBe('absolute');
  });

  it('calls onHidden after it finishes dismissing once inactive', () => {
    jest.useFakeTimers();
    const onHidden = jest.fn();
    const { rerender } = render(<SplashScreenOverlay active onHidden={onHidden} />);
    expect(onHidden).not.toHaveBeenCalled();

    rerender(<SplashScreenOverlay active={false} onHidden={onHidden} />);
    act(() => {
      jest.runAllTimers();
    });
    expect(onHidden).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
