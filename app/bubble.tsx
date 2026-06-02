import { BlurMask, Canvas, Circle, Group, RadialGradient, vec } from '@shopify/react-native-skia';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

type Props = {
  id: string;
  size?: number;
  startX?: number;   
  startY?: number;   
  margin?: number;   
  onChange?: (id: string, x: number, y: number) => void;
  canMoveTo?: (id: string, x: number, y: number) => boolean;
  contactName?: string;
  callCount?: number; // Number of times called from this app
  onDelete?: () => void;
  onDeleteButtonShow?: () => void; // Callback when delete button is shown
  hideDeleteButton?: boolean; // Parent can force hide the delete button
  onTap?: () => void; // Callback when bubble is tapped (not dragged)
};

export default function Bubble({
  id,
  size = 140,
  startX = 80,
  startY = 200,
  margin = 6,
  onChange,
  canMoveTo,
  contactName,
  callCount = 0,
  onDelete,
  onDeleteButtonShow,
  hideDeleteButton = false,
  onTap,
}: Props) {
  const half = size / 2;
  const [showDeleteButton, setShowDeleteButton] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPressActive = useRef(false);

  // Hide delete button when parent requests it
  useEffect(() => {
    if (hideDeleteButton) {
      setShowDeleteButton(false);
      isLongPressActive.current = false;
    }
  }, [hideDeleteButton]);

  // Store the center position (home position) - bubbles always return here
  const centerX = useRef(startX);
  const centerY = useRef(startY);
  
  // Track the current drag offset during interaction
  const dragOffset = useRef({ x: 0, y: 0 });

  const translate = useRef(new Animated.ValueXY({ x: startX, y: startY })).current;
  
  // Update center position when props change
  useEffect(() => {
    centerX.current = startX;
    centerY.current = startY;
    // Reset to center when center position changes
    translate.setValue({ x: startX, y: startY });
    dragOffset.current = { x: 0, y: 0 };
  }, [startX, startY]);

  // Note: tryMoveTo is no longer needed since bubbles always return to center
  // Keeping it for backward compatibility but it won't be used
  const tryMoveTo = (candX: number, candY: number) => {
    // During drag, we allow free movement
    translate.setValue({ x: candX, y: candY });
    return true;
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        isLongPressActive.current = false;
        // Start long press timer (1 second = 1000ms)
        longPressTimer.current = setTimeout(() => {
          isLongPressActive.current = true;
          setShowDeleteButton(true);
          if (onDeleteButtonShow) {
            onDeleteButtonShow();
          }
        }, 600);
      },
      onPanResponderMove: (_, gesture) => {
        // If user moves significantly, cancel long press
        if (Math.abs(gesture.dx) > 5 || Math.abs(gesture.dy) > 5) {
          if (longPressTimer.current) {
            clearTimeout(longPressTimer.current);
            longPressTimer.current = null;
          }
          isLongPressActive.current = false;
          setShowDeleteButton(false);
        }
        
        // Update drag offset and position relative to center
        dragOffset.current = { x: gesture.dx, y: gesture.dy };
        const candX = centerX.current + gesture.dx;
        const candY = centerY.current + gesture.dy;
        // Use tryMoveTo to respect screen bounds during drag
        tryMoveTo(candX, candY);
      },
      onPanResponderRelease: (_, gesture) => {
        // Clear long press timer on release
        if (longPressTimer.current) {
          clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
        
        // If delete button is showing and user didn't move much, don't update position
        // This allows the delete button to be clickable
        if (isLongPressActive.current && Math.abs(gesture.dx) < 5 && Math.abs(gesture.dy) < 5) {
          return;
        }
        
        // Detect tap (no significant movement and no long press)
        if (Math.abs(gesture.dx) < 5 && Math.abs(gesture.dy) < 5 && !isLongPressActive.current) {
          if (onTap) {
            onTap();
          }
          return;
        }
        
        // Always return to center position on release
        dragOffset.current = { x: 0, y: 0 };
        
        // Animate back to center with spring animation
        Animated.spring(translate, {
          toValue: { x: centerX.current, y: centerY.current },
          friction: 7,
          tension: 40,
          useNativeDriver: false,
        }).start(() => {
          // Notify parent that bubble has returned to center
          if (onChange) {
            onChange(id, centerX.current, centerY.current);
          }
        });
      },
    })
  ).current;

  const formatCallCount = (count: number): string => {
    if (count === 0) return 'No calls';
    if (count === 1) return '1 call';
    return `${count} calls`;
  };

  const callCountText = formatCallCount(callCount);

  // Calculate the best position for the delete button to avoid overlaps
  const getDeleteButtonPosition = () => {
    const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
    const buttonSize = size * 0.25;
    const offset = size * 0.1;
    
    // Get the bubble's center position (centerX/centerY are top-left corner)
    const bubbleCenterX = centerX.current + size / 2;
    const bubbleCenterY = centerY.current + size / 2;
    const screenCenterX = screenWidth / 2;
    const screenCenterY = screenHeight / 2;
    
    // Calculate potential corner positions (relative to bubble's top-left corner)
    const corners = [
      { // Top-right
        top: -offset,
        right: -offset,
        left: undefined,
        bottom: undefined,
        // Button center position for distance calculation
        buttonCenterX: centerX.current + size + buttonSize / 2 - offset,
        buttonCenterY: centerY.current - buttonSize / 2 + offset,
      },
      { // Top-left
        top: -offset,
        left: -offset,
        right: undefined,
        bottom: undefined,
        buttonCenterX: centerX.current - buttonSize / 2 + offset,
        buttonCenterY: centerY.current - buttonSize / 2 + offset,
      },
      { // Bottom-right
        bottom: -offset,
        right: -offset,
        top: undefined,
        left: undefined,
        buttonCenterX: centerX.current + size + buttonSize / 2 - offset,
        buttonCenterY: centerY.current + size + buttonSize / 2 - offset,
      },
      { // Bottom-left
        bottom: -offset,
        left: -offset,
        top: undefined,
        right: undefined,
        buttonCenterX: centerX.current - buttonSize / 2 + offset,
        buttonCenterY: centerY.current + size + buttonSize / 2 - offset,
      },
    ];
    
    // Calculate distance from screen center for each corner
    // Pick the corner that's furthest from the screen center (most likely to be visible)
    let bestCorner = corners[0];
    let maxDistance = 0;
    
    corners.forEach(corner => {
      const dx = corner.buttonCenterX - screenCenterX;
      const dy = corner.buttonCenterY - screenCenterY;
      const distance = Math.sqrt(dx * dx + dy * dy);
      
      if (distance > maxDistance) {
        maxDistance = distance;
        bestCorner = corner;
      }
    });
    
    // Return only the style properties (remove buttonCenterX/Y)
    const { buttonCenterX, buttonCenterY, ...styleProps } = bestCorner;
    return styleProps;
  };

  const deleteButtonPosition = showDeleteButton ? getDeleteButtonPosition() : null;

  return (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        styles.wrap,
        { width: size, height: size, transform: [{ translateX: translate.x }, { translateY: translate.y }] },
      ]}
    >
      <Canvas style={{ width: size, height: size }}>
        <Group>
          <Circle cx={half} cy={half} r={half * 0.98}>
            <RadialGradient
              c={vec(half * 0.65, half * 0.6)}
              r={half}
              colors={[
                'rgba(255,255,255,0.70)',
                'rgba(102,204,255,0.60)',
                'rgba(123,80,255,0.40)',
                'rgba(101,239,225,0.30)',
                'rgba(255,255,255,0.25)',
              ]}
            />
          </Circle>

          <Circle cx={half} cy={half} r={half * 0.98} color="rgba(255,255,255,0.18)">
            <BlurMask blur={2.5} style="normal" />
          </Circle>

          <Circle cx={half * 0.55} cy={half * 0.45} r={half * 0.22} color="rgba(255,255,255,0.85)">
            <BlurMask blur={8} style="normal" />
          </Circle>

          <Circle cx={half * 0.72} cy={half * 0.35} r={half * 0.10} color="rgba(255,255,255,0.55)">
            <BlurMask blur={6} style="normal" />
          </Circle>

          <Circle cx={half} cy={half} r={half * 0.65}>
            <RadialGradient
              c={vec(half * 0.9, half * 0.85)}
              r={half * 0.9}
              colors={[
                'rgba(255,255,255,0.0)',
                'rgba(123,104,238,0.18)',
                'rgba(72,209,204,0.18)',
                'rgba(67,191,255,0.14)',
              ]}
            />
          </Circle>
        </Group>
      </Canvas>
      {contactName && (
        <View style={[styles.textContainer, { width: size, height: size }]}>
          <Text style={[styles.name, { fontSize: size * 0.14 }]} numberOfLines={1}>
            {contactName}
          </Text>
          <Text style={[styles.duration, { fontSize: size * 0.1 }]}>
            {callCountText}
          </Text>
        </View>
      )}
      {showDeleteButton && !hideDeleteButton && onDelete && deleteButtonPosition && (
        <TouchableOpacity
          style={[styles.deleteButton, { 
            ...deleteButtonPosition,
            width: size * 0.25,
            height: size * 0.25,
            borderRadius: size * 0.125,
          }]}
          onPress={() => {
            setShowDeleteButton(false);
            onDelete();
          }}
          activeOpacity={0.7}
        >
          <Text style={[styles.deleteButtonText, { fontSize: size * 0.15 }]}>×</Text>
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute' },
  textContainer: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
    top: 0,
    left: 0,
  },
  name: {
    color: '#fff',
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.3)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
    textAlign: 'center',
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  duration: {
    color: '#fff',
    fontWeight: '500',
    textShadowColor: 'rgba(0, 0, 0, 0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
    textAlign: 'center',
    marginTop: 4,
    opacity: 0.9,
  },
  deleteButton: {
    position: 'absolute',
    backgroundColor: '#ff6b81',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 5,
    shadowColor: '#112233',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    zIndex: 1000,
  },
  deleteButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    lineHeight: 1,
  },
});
