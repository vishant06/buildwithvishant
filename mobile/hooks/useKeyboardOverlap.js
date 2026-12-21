import { useCallback, useEffect, useRef } from "react";
import { Animated, Dimensions, Keyboard, Platform } from "react-native";
import { keyboardOverlap, keyboardTopFrom } from "../utils/keyboard.js";

// Keeps the content of a screen (e.g. a chat's input bar) above the keyboard on every Android / iOS setup.
//
// Why not KeyboardAvoidingView: with Android edge-to-edge (the default in current Expo SDKs) the window is no longer
// resized for the keyboard, and `behavior="height"` plus a hard-coded offset is wrong as soon as the header, tab bar,
// fullscreen mode or screen size changes. Instead this measures where the container really is on screen, compares it
// to where the keyboard really starts, and pads the container by exactly the covered amount. If the system already
// resized the window (older Android / adjustResize) the overlap is 0, so nothing is applied twice.
//
// Usage:
//   const { ref, onLayout, paddingBottom } = useKeyboardOverlap();
//   <Animated.View ref={ref} onLayout={onLayout} style={{ flex: 1, paddingBottom }}>...</Animated.View>
export default function useKeyboardOverlap() {
  const ref = useRef(null);
  const paddingBottom = useRef(new Animated.Value(0)).current;
  const keyboardTop = useRef(null); // null = keyboard hidden
  const current = useRef(0);

  const apply = useCallback(
    (next, duration) => {
      if (next === current.current) return;
      current.current = next;
      Animated.timing(paddingBottom, { toValue: next, duration, useNativeDriver: false }).start();
    },
    [paddingBottom]
  );

  const measure = useCallback(
    (duration = 100) => {
      if (keyboardTop.current == null) return apply(0, duration);
      const node = ref.current;
      if (!node?.measureInWindow) return undefined;
      node.measureInWindow((_x, y, _width, height) => {
        if (keyboardTop.current == null) return;
        apply(keyboardOverlap(y + height, keyboardTop.current), duration);
      });
      return undefined;
    },
    [apply]
  );

  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillChangeFrame" : "keyboardDidShow", (event) => {
      keyboardTop.current = keyboardTopFrom(event, Dimensions.get("window").height);
      // the keyboard may be shown while the layout is still settling: measure now and once more a frame later
      measure(event?.duration || 120);
      setTimeout(() => measure(60), 60);
    });
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", (event) => {
      keyboardTop.current = null;
      apply(0, event?.duration || 120);
    });
    return () => { show.remove(); hide.remove(); };
  }, [measure, apply]);

  // the container itself moved or resized (rotation, fullscreen toggle, header change): re-measure
  const onLayout = useCallback(() => measure(0), [measure]);

  return { ref, onLayout, paddingBottom };
}
