import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ExpoContacts from 'expo-contacts';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Dimensions, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Bubble from '../bubble';

const STORAGE_KEY = 'contact_bubbles';
const SELECTED_CONTACTS_KEY = 'selected_contact_ids';
const CALL_COUNTS_KEY = 'app_call_counts'; // Track calls made from the app

type BubbleState = { 
  id: string; 
  size: number; 
  x: number; 
  y: number;
  contactId: string;
  contactName: string;
  callCount: number; // Number of times called from this app
  phoneNumber?: string; // Phone number for making calls
};

export default function Contacts() {
  const router = useRouter();
  const { width, height } = Dimensions.get('window');
  const [bubbles, setBubbles] = useState<BubbleState[]>([]);
  const [allContacts, setAllContacts] = useState<ExpoContacts.Contact[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<'undetermined' | 'granted' | 'denied'>('undetermined');
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [contactToDelete, setContactToDelete] = useState<{ id: string; name: string } | null>(null);
  const [maxLimitModalVisible, setMaxLimitModalVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeDeleteBubbleId, setActiveDeleteBubbleId] = useState<string | null>(null);
  const deleteButtonTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteButtonShowTimeRef = useRef<number | null>(null);

  const bubbleMapRef = useRef<Map<string, BubbleState>>(new Map());
  const syncMap = (arr: BubbleState[]) => {
    const m = bubbleMapRef.current;
    m.clear();
    arr.forEach(b => m.set(b.id, b));
  };

  const loadContacts = useCallback(async () => {
    try {
      setLoading(true);
      const { status } = await ExpoContacts.requestPermissionsAsync();
      setPermissionStatus(status);
      
      if (status === 'granted') {
        const { data } = await ExpoContacts.getContactsAsync({
          fields: [ExpoContacts.Fields.Name, ExpoContacts.Fields.PhoneNumbers],
          sort: ExpoContacts.SortTypes.FirstName,
        });
        setAllContacts(data || []);
      }
    } catch (error) {
      console.error('Error loading contacts:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load bubbles from storage on mount
  useEffect(() => {
    loadBubblesFromStorage();
    loadContacts();
    // updateBubbleCallCounts will be called after bubbles are loaded
  }, [loadContacts]);

  // Re-arrange bubbles when screen dimensions change
  useEffect(() => {
    if (bubbles.length > 0) {
      setBubbles(prev => arrangeBubblesInCircle(prev));
    }
  }, [width, height]);

  // Save bubbles to storage whenever they change
  // Skip saving on initial load to prevent overwriting with empty array
  const isInitialLoad = useRef(true);
  useEffect(() => {
    // Skip saving on initial mount (bubbles will be loaded from storage)
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }
    saveBubblesToStorage();
  }, [bubbles, selectedContactIds]);

  // Update bubble call counts when component focuses (e.g., returning from call screen)
  // Only update if bubbles are already loaded (not on initial mount)
  const isInitialMount = useRef(true);
  useFocusEffect(
    useCallback(() => {
      // Skip on initial mount - let loadBubblesFromStorage handle it
      if (isInitialMount.current) {
        isInitialMount.current = false;
        return;
      }
      // Only update if we have bubbles loaded
      if (bubbles.length > 0) {
        updateBubbleCallCounts();
      }
    }, [bubbles.length])
  );

  // Restore phone numbers for bubbles when contacts are loaded
  useEffect(() => {
    if (allContacts.length > 0 && bubbles.length > 0) {
      setBubbles(prev => {
        let hasChanges = false;
        const updated = prev.map(bubble => {
          // If bubble already has phone number, keep it
          if (bubble.phoneNumber) {
            return bubble;
          }
          // Otherwise, try to find and restore from contacts
          const contact = allContacts.find(c => (c as any).id === bubble.contactId);
          if (contact && contact.phoneNumbers && contact.phoneNumbers.length > 0) {
            hasChanges = true;
            return {
              ...bubble,
              phoneNumber: contact.phoneNumbers[0].number,
            };
          }
          return bubble;
        });
        // Only update state if there were actual changes
        return hasChanges ? updated : prev;
      });
    }
  }, [allContacts, bubbles.length]);

  // Normalize phone number for consistent lookup (same as in makeacall.tsx)
  const normalizePhoneNumber = (phoneNumber: string): string => {
    if (!phoneNumber) return '';
    return phoneNumber.replace(/[^\d+]/g, '');
  };

  // Load call counts from storage
  const loadCallCounts = async (): Promise<Record<string, number>> => {
    try {
      const countsJson = await AsyncStorage.getItem(CALL_COUNTS_KEY);
      return countsJson ? JSON.parse(countsJson) : {};
    } catch (error) {
      console.error('Error loading call counts:', error);
      return {};
    }
  };

  const getBubbleSize = (callPercentage: number, scaleFactor: number = 1): number => {
    // Use percentage of screen width (vw equivalent)
    const MIN_SIZE_PERCENT = 0.15; // 15% of screen width
    const MAX_SIZE_PERCENT = 0.50; // 50% of screen width
    
    const MIN_SIZE = width * MIN_SIZE_PERCENT;
    const MAX_SIZE = width * MAX_SIZE_PERCENT;
    
    // If no calls (0%), return minimum size
    if (callPercentage === 0) return MIN_SIZE;
    
    // Calculate size based on percentage of total calls
    // Scale from MIN_SIZE to MAX_SIZE based on call percentage (0-100%)
    // Example: 0% calls = MIN_SIZE, 100% calls = MAX_SIZE
    const sizeRange = MAX_SIZE - MIN_SIZE;
    const calculatedSize = MIN_SIZE + (sizeRange * (callPercentage / 100));
    
    // Apply scale factor to allow dynamic scaling when max is reached
    return calculatedSize * scaleFactor;
  };

  // Calculate scale factor to ensure no bubble exceeds MAX_SIZE
  const calculateScaleFactor = (bubblesWithPercentages: Array<{ callPercentage: number }>): number => {
    const MAX_SIZE_PERCENT = 0.50; // 50% of screen width
    const MAX_SIZE = width * MAX_SIZE_PERCENT;
    const MIN_SIZE_PERCENT = 0.15; // 15% of screen width
    const MIN_SIZE = width * MIN_SIZE_PERCENT;
    const sizeRange = MAX_SIZE - MIN_SIZE;
    
    // Find the largest calculated size (without scaling)
    let maxCalculatedSize = MIN_SIZE;
    bubblesWithPercentages.forEach(bubble => {
      if (bubble.callPercentage > 0) {
        const calculatedSize = MIN_SIZE + (sizeRange * (bubble.callPercentage / 100));
        maxCalculatedSize = Math.max(maxCalculatedSize, calculatedSize);
      }
    });
    
    // If the largest bubble exceeds MAX_SIZE, calculate scale factor to fit it
    if (maxCalculatedSize > MAX_SIZE) {
      return MAX_SIZE / maxCalculatedSize;
    }
    
    // No scaling needed
    return 1;
  };

  // Update bubble call counts from storage and calculate sizes based on percentage
  const updateBubbleCallCounts = useCallback(async () => {
    const callCounts = await loadCallCounts();
    setBubbles(prev => {
      // Don't update if bubbles array is empty (might be during initial load)
      if (prev.length === 0) {
        return prev;
      }
      
      // First, get all call counts for bubbles
      const bubblesWithCounts = prev.map(bubble => {
        if (bubble.phoneNumber) {
          const normalizedNumber = normalizePhoneNumber(bubble.phoneNumber);
          const count = callCounts[normalizedNumber] || 0;
          return { ...bubble, callCount: count };
        }
        return { ...bubble, callCount: 0 };
      });
      
      // Calculate total calls across all bubbles
      const totalCalls = bubblesWithCounts.reduce((sum, bubble) => sum + bubble.callCount, 0);
      
      // Calculate percentages for all bubbles
      const bubblesWithPercentages = bubblesWithCounts.map(bubble => ({
        ...bubble,
        callPercentage: totalCalls > 0 ? (bubble.callCount / totalCalls) * 100 : 0,
      }));
      
      // Calculate scale factor to ensure no bubble exceeds MAX_SIZE
      const scaleFactor = calculateScaleFactor(bubblesWithPercentages);
      
      // Update bubbles with percentage and size (with scaling applied)
      const updated = bubblesWithPercentages.map(bubble => {
        const newSize = getBubbleSize(bubble.callPercentage, scaleFactor);
        return {
          ...bubble,
          size: newSize,
        };
      });
      
      return arrangeBubblesInCircle(updated);
    });
  }, [width]);

  const saveBubblesToStorage = async () => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(bubbles));
      await AsyncStorage.setItem(SELECTED_CONTACTS_KEY, JSON.stringify(Array.from(selectedContactIds)));
    } catch (error) {
      console.error('Error saving bubbles to storage:', error);
    }
  };

  const loadBubblesFromStorage = async () => {
    try {
      const savedBubbles = await AsyncStorage.getItem(STORAGE_KEY);
      const savedContactIds = await AsyncStorage.getItem(SELECTED_CONTACTS_KEY);
      const callCounts = await loadCallCounts();
      
      if (savedBubbles) {
        const parsedBubbles = JSON.parse(savedBubbles);
        // Update bubbles with call counts (sizes will be calculated by updateBubbleCallCounts)
        const updatedBubbles = parsedBubbles.map((bubble: any) => {
          // Migrate from callDuration to callCount if needed
          let callCount = 0;
          if (bubble.callCount !== undefined) {
            callCount = bubble.callCount;
          } else if (bubble.phoneNumber) {
            const normalizedNumber = normalizePhoneNumber(bubble.phoneNumber);
            callCount = callCounts[normalizedNumber] || 0;
          }
          // Size will be calculated based on percentage in updateBubbleCallCounts
          return {
            ...bubble,
            callCount,
            size: width * 0.15, // Temporary minimum size, will be updated
          };
        });
        // Arrange all bubbles in circular pattern when loading from storage
        const arrangedBubbles = arrangeBubblesInCircle(updatedBubbles);
        setBubbles(arrangedBubbles);
        syncMap(arrangedBubbles);
        // Update call counts and calculate sizes based on percentage
        // Use setTimeout to ensure state is set before updating
        setTimeout(() => {
          updateBubbleCallCounts();
        }, 0);
      }
      
      if (savedContactIds) {
        const parsedIds = JSON.parse(savedContactIds);
        setSelectedContactIds(new Set(parsedIds));
      }
    } catch (error) {
      console.error('Error loading bubbles from storage:', error);
    }
  };


  // Arrange bubbles in a compact cluster pattern - one in center, others around it
  // This fills the center and creates a dense, tight arrangement
  const getClusterPosition = (
    index: number,
    totalBubbles: number,
    bubbleSize: number,
    allBubbles: BubbleState[]
  ): { x: number; y: number } => {
    const centerX = width / 2;
    const centerY = height / 2;
    
    // Single bubble: place at exact center
    if (totalBubbles === 1) {
      return {
        x: centerX - bubbleSize / 2,
        y: centerY - bubbleSize / 2,
      };
    }
    
    // Two bubbles: place side by side at center
    if (totalBubbles === 2) {
      const otherSize = allBubbles[1 - index].size;
      const spacing = (bubbleSize + otherSize) / 2;
      return {
        x: centerX + (index === 0 ? -spacing : spacing) - bubbleSize / 2,
        y: centerY - bubbleSize / 2,
      };
    }
    
    // Three or more bubbles: one in center, others around it
    if (index === 0) {
      // First bubble goes in the center
      return {
        x: centerX - bubbleSize / 2,
        y: centerY - bubbleSize / 2,
      };
    }
    
    // Remaining bubbles arranged around the center bubble
    const centerBubbleSize = allBubbles[0].size;
    const outerBubbles = totalBubbles - 1;
    const angleStep = (2 * Math.PI) / outerBubbles;
    // Offset by -π/2 to start from top
    const angle = angleStep * (index - 1) - Math.PI / 2;
    
    // Calculate radius: center bubble radius + outer bubble radius + small gap
    const radius = (centerBubbleSize + bubbleSize) / 2;
    
    // Position around center
    const x = centerX + radius * Math.cos(angle) - bubbleSize / 2;
    const y = centerY + radius * Math.sin(angle) - bubbleSize / 2;
    
    return { x, y };
  };
  
  // Recalculate all bubble positions in compact cluster arrangement
  const arrangeBubblesInCircle = (bubblesList: BubbleState[]): BubbleState[] => {
    if (bubblesList.length === 0) return bubblesList;
    
    // Sort bubbles by size (largest first) so the biggest one goes in center
    const sortedBubbles = [...bubblesList].sort((a, b) => b.size - a.size);
    
    // Create a map from original index to sorted index
    const indexMap = new Map<string, number>();
    sortedBubbles.forEach((bubble, sortedIndex) => {
      const originalIndex = bubblesList.findIndex(b => b.id === bubble.id);
      indexMap.set(bubble.id, originalIndex);
    });
    
    // Calculate positions for sorted bubbles
    const positionedBubbles = sortedBubbles.map((bubble, sortedIndex) => {
      const position = getClusterPosition(sortedIndex, bubblesList.length, bubble.size, sortedBubbles);
      return {
        ...bubble,
        x: position.x,
        y: position.y,
      };
    });
    
    // Restore original order
    return bubblesList.map(bubble => {
      const sortedBubble = positionedBubbles.find(b => b.id === bubble.id);
      return sortedBubble || bubble;
    });
  };

  const handleAddContactPress = () => {
    // Check if maximum limit reached (7 bubbles) before opening modal
    if (bubbles.length >= 7) {
      setMaxLimitModalVisible(true);
      return;
    }
    setShowModal(true);
  };

  const closeMaxLimitModal = () => {
    setMaxLimitModalVisible(false);
  };

  const addContactToBubbles = async (contact: ExpoContacts.Contact) => {
    const contactId = (contact as any).id || `contact-${Date.now()}`;
    const bubbleId = `bubble-${contactId}-${Date.now()}`;
    
    // Get the first available phone number
    const phoneNumber = contact.phoneNumbers && contact.phoneNumbers.length > 0
      ? contact.phoneNumbers[0].number
      : undefined;
    
    // Get call count for this phone number
    const callCounts = await loadCallCounts();
    const normalizedNumber = phoneNumber ? normalizePhoneNumber(phoneNumber) : '';
    const callCount = normalizedNumber ? (callCounts[normalizedNumber] || 0) : 0;
    
    setBubbles(prev => {
      // Create new bubble with temporary size
      const newBubble: BubbleState = {
        id: bubbleId,
        size: width * 0.15, // Temporary minimum size
        x: 0, // Will be set by arrangeBubblesInCircle
        y: 0, // Will be set by arrangeBubblesInCircle
        contactId: contactId,
        contactName: contact.name || 'Unknown',
        callCount: callCount,
        phoneNumber: phoneNumber,
      };
      
      const updated = [...prev, newBubble];
      
      // Calculate total calls including the new bubble
      const totalCalls = updated.reduce((sum, bubble) => sum + bubble.callCount, 0);
      
      // Calculate percentages for all bubbles
      const bubblesWithPercentages = updated.map(bubble => ({
        ...bubble,
        callPercentage: totalCalls > 0 ? (bubble.callCount / totalCalls) * 100 : 0,
      }));
      
      // Calculate scale factor to ensure no bubble exceeds MAX_SIZE
      const scaleFactor = calculateScaleFactor(bubblesWithPercentages);
      
      // Calculate percentage and size for all bubbles (with scaling applied)
      const bubblesWithSizes = bubblesWithPercentages.map(bubble => {
        const newSize = getBubbleSize(bubble.callPercentage, scaleFactor);
        return {
          ...bubble,
          size: newSize,
        };
      });
      
      // Arrange all bubbles in circular pattern
      const arranged = arrangeBubblesInCircle(bubblesWithSizes);
      syncMap(arranged);
      return arranged;
    });
    
    setSelectedContactIds(prev => new Set(prev).add(contactId));
  };

  const removeBubble = async (contactId: string) => {
    // Find the bubble to get its phone number before removing
    const bubbleToRemove = bubbles.find(b => b.contactId === contactId);
    
    // Remove call count from storage if phone number exists
    if (bubbleToRemove?.phoneNumber) {
      try {
        const normalizedNumber = normalizePhoneNumber(bubbleToRemove.phoneNumber);
        const callCounts = await loadCallCounts();
        if (callCounts[normalizedNumber]) {
          delete callCounts[normalizedNumber];
          await AsyncStorage.setItem(CALL_COUNTS_KEY, JSON.stringify(callCounts));
        }
      } catch (error) {
        console.error('Error removing call count from storage:', error);
      }
    }
    
    setBubbles(prev => {
      const filtered = prev.filter(b => b.contactId !== contactId);
      // Re-arrange remaining bubbles in circular pattern
      const arranged = arrangeBubblesInCircle(filtered);
      syncMap(arranged);
      return arranged;
    });
    setSelectedContactIds(prev => {
      const updated = new Set(prev);
      updated.delete(contactId);
      return updated;
    });
    // Storage will be saved automatically by the useEffect hook when bubbles/selectedContactIds change
  };

  const hideDeleteButton = useCallback(() => {
    setActiveDeleteBubbleId(null);
    deleteButtonShowTimeRef.current = null;
    if (deleteButtonTimeoutRef.current) {
      clearTimeout(deleteButtonTimeoutRef.current);
      deleteButtonTimeoutRef.current = null;
    }
  }, []);

  const showDeleteButtonForBubble = useCallback((bubbleId: string) => {
    // Hide any previously active delete button
    hideDeleteButton();
    
    // Set the new active bubble
    setActiveDeleteBubbleId(bubbleId);
    deleteButtonShowTimeRef.current = Date.now();
    
    // Auto-hide after 5 seconds
    deleteButtonTimeoutRef.current = setTimeout(() => {
      hideDeleteButton();
    }, 5000);
  }, [hideDeleteButton]);

  // Hide delete button when navigating away
  useFocusEffect(
    useCallback(() => {
      return () => {
        hideDeleteButton();
      };
    }, [hideDeleteButton])
  );

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (deleteButtonTimeoutRef.current) {
        clearTimeout(deleteButtonTimeoutRef.current);
      }
    };
  }, []);

  const handleDeleteBubble = (contactId: string) => {
    const bubble = bubbles.find(b => b.contactId === contactId);
    const contactName = bubble?.contactName || 'Unknown';
    setContactToDelete({ id: contactId, name: contactName });
    setDeleteModalVisible(true);
    hideDeleteButton(); // Hide delete button when opening delete modal
  };

  const confirmDelete = async () => {
    if (contactToDelete) {
      await removeBubble(contactToDelete.id);
      setDeleteModalVisible(false);
      setContactToDelete(null);
    }
  };

  const cancelDelete = () => {
    setDeleteModalVisible(false);
    setContactToDelete(null);
  };

  const handleScreenTap = () => {
    // Only hide if delete button has been shown for at least 100ms
    // This prevents accidental hiding when the delete button first appears
    if (deleteButtonShowTimeRef.current && Date.now() - deleteButtonShowTimeRef.current > 100) {
      hideDeleteButton();
    }
  };

  const handleBubbleTap = (contactId: string) => {
    const bubble = bubbles.find(b => b.contactId === contactId);
    if (bubble && bubble.phoneNumber) {
      router.push({
        pathname: '/makeacall',
        params: {
          contactName: bubble.contactName,
          phoneNumber: bubble.phoneNumber,
        },
      });
    } else {
      Alert.alert('No Phone Number', 'This contact does not have a phone number.');
    }
  };

  const canMoveTo = (id: string, x: number, y: number) => {
    const curr = bubbleMapRef.current.get(id);
    if (!curr) return true;

    // Keep inside screen bounds during drag (bubbles always return to center on release)
    if (x < 0 || y < 0) return false;
    if (x + curr.size > width) return false;
    if (y + curr.size > height) return false;

    // No need to check collisions with other bubbles since they all return to center
    return true;
  };

  const onChange = (id: string, x: number, y: number) => {
    setBubbles(prev => {
      const next = prev.map(b => (b.id === id ? { ...b, x, y } : b));
      syncMap(next);
      return next;
    });
  };

  useMemo(() => syncMap(bubbles), [bubbles]);

  // Filter contacts based on search query
  const filteredContacts = useMemo(() => {
    if (!searchQuery.trim()) {
      return allContacts;
    }
    const query = searchQuery.toLowerCase().trim();
    return allContacts.filter(contact => {
      const name = (contact.name || '').toLowerCase();
      // Also search in phone numbers if available
      const phoneNumbers = (contact.phoneNumbers || [])
        .map(p => p.number || '')
        .join(' ')
        .toLowerCase();
      return name.includes(query) || phoneNumbers.includes(query);
    });
  }, [allContacts, searchQuery]);

  const renderContactItem = ({ item }: { item: ExpoContacts.Contact }) => {
    const contactId = (item as any).id || `contact-${Date.now()}`;
    const isSelected = selectedContactIds.has(contactId);
    
    return (
      <TouchableOpacity
        style={[styles.contactItem, isSelected && styles.contactItemSelected]}
        onPress={async () => {
          if (isSelected) {
            await removeBubble(contactId);
          } else {
            addContactToBubbles(item);
          }
        }}
      >
        <View style={styles.contactInfo}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {item.name ? item.name.substring(0, 2).toUpperCase() : '??'}
            </Text>
          </View>
          <Text style={styles.contactName}>{item.name || 'Unknown'}</Text>
        </View>
        {isSelected && <Text style={styles.checkmark}>✓</Text>}
      </TouchableOpacity>
    );
  };

  return (
    <Pressable 
      style={styles.container}
      onPress={handleScreenTap}
    >
      {bubbles.map(b => (
        <Bubble
          key={b.id}
          id={b.id}
          size={b.size}
          startX={b.x}
          startY={b.y}
          onChange={onChange}
          canMoveTo={canMoveTo}
          contactName={b.contactName}
          callCount={b.callCount}
          onDelete={() => handleDeleteBubble(b.contactId)}
          onDeleteButtonShow={() => showDeleteButtonForBubble(b.id)}
          hideDeleteButton={activeDeleteBubbleId !== b.id}
          onTap={() => handleBubbleTap(b.contactId)}
        />
      ))}
      
      <TouchableOpacity
        style={styles.fab}
        onPress={handleAddContactPress}
        activeOpacity={0.8}
      >
        <Ionicons name="add" size={32} color="#fff" />
      </TouchableOpacity>

      <Modal
        visible={showModal}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setShowModal(false)}
      >
        <View style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Select Contacts</Text>
            <TouchableOpacity 
              style={styles.doneButton}
              onPress={() => {
                setShowModal(false);
                setSearchQuery(''); // Clear search when closing modal
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.closeButton}>Done</Text>
            </TouchableOpacity>
          </View>

          {/* Search Bar */}
          {!loading && permissionStatus === 'granted' && (
            <View style={styles.searchContainer}>
              <TextInput
                style={styles.searchInput}
                placeholder="Search contacts..."
                placeholderTextColor="#999"
                value={searchQuery}
                onChangeText={setSearchQuery}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
          )}
          
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" />
              <Text style={styles.loadingText}>Loading contacts...</Text>
            </View>
          ) : permissionStatus !== 'granted' ? (
            <View style={styles.center}>
              <Text style={styles.errorText}>
                Contacts permission is required. Please grant permission in settings.
              </Text>
              <TouchableOpacity style={styles.retryButton} onPress={loadContacts}>
                <Text style={styles.retryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={filteredContacts}
              keyExtractor={(item) => (item as any).id || `contact-${Date.now()}`}
              renderItem={renderContactItem}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                searchQuery.trim() ? (
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>No contacts found</Text>
                  </View>
                ) : null
              }
            />
          )}
        </View>
      </Modal>

      {/* Custom Delete Confirmation Modal */}
      <Modal
        visible={deleteModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={cancelDelete}
      >
        <View style={styles.deleteModalOverlay}>
          <View style={styles.deleteModalContent}>
            <View style={styles.deleteModalHeader}>
              <Text style={styles.deleteModalTitle}>Delete Contact</Text>
            </View>
            
            <View style={styles.deleteModalBody}>
              <Text style={styles.deleteModalMessage}>
                Are you sure you want to remove
              </Text>
              <Text style={styles.deleteModalContactName}>
                {contactToDelete?.name || 'this contact'}
              </Text>
              <Text style={styles.deleteModalMessage}>
                from your MY7?
              </Text>
            </View>

            <View style={styles.deleteModalButtons}>
              <TouchableOpacity
                style={[styles.deleteModalButton, styles.deleteModalCancelButton]}
                onPress={cancelDelete}
                activeOpacity={0.7}
              >
                <Text style={styles.deleteModalCancelText}>Cancel</Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.deleteModalButton, styles.deleteModalConfirmButton]}
                onPress={confirmDelete}
                activeOpacity={0.7}
              >
                <Text style={styles.deleteModalConfirmText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Maximum Limit Reached Modal */}
      <Modal
        visible={maxLimitModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={closeMaxLimitModal}
      >
        <View style={styles.deleteModalOverlay}>
          <View style={styles.deleteModalContent}>
            <View style={styles.deleteModalHeader}>
              <Text style={styles.deleteModalTitle}>Maximum Limit Reached</Text>
            </View>
            
            <View style={styles.deleteModalBody}>
              <Text style={styles.deleteModalMessage}>
                You can only add up to 7 contacts.
              </Text>
              <Text style={styles.deleteModalMessage}>
                Please remove a contact first to add a new one.
              </Text>
            </View>

            <View style={styles.deleteModalButtons}>
              <TouchableOpacity
                style={[styles.deleteModalButton, styles.deleteModalConfirmButton]}
                onPress={closeMaxLimitModal}
                activeOpacity={0.7}
              >
                <Text style={styles.deleteModalConfirmText}>OK</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: '#0E2A44' 
  },
  fab: {
    position: 'absolute',
    bottom: 30,
    right: 30,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#4A90E2',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4.65,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#fff',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 50,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    backgroundColor: '#f5f5f5',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#000',
  },
  doneButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    minWidth: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    fontSize: 18,
    color: '#4A90E2',
    fontWeight: '600',
  },
  searchContainer: {
    padding: 15,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
  },
  searchInput: {
    backgroundColor: '#f5f5f5',
    borderRadius: 10,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 16,
    color: '#000',
    borderWidth: 1,
    borderColor: '#e0e0e0',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
  },
  listContent: {
    padding: 10,
  },
  contactItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 15,
    marginVertical: 5,
    backgroundColor: '#f9f9f9',
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  contactItemSelected: {
    backgroundColor: '#E3F2FD',
    borderColor: '#4A90E2',
  },
  contactInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#4A90E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  contactName: {
    fontSize: 16,
    color: '#000',
    fontWeight: '500',
  },
  checkmark: {
    fontSize: 24,
    color: '#4A90E2',
    fontWeight: 'bold',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 10,
    color: '#666',
  },
  errorText: {
    color: '#666',
    textAlign: 'center',
    marginBottom: 20,
  },
  retryButton: {
    backgroundColor: '#4A90E2',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontWeight: '600',
  },
  // Delete Modal Styles
  deleteModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteModalContent: {
    backgroundColor: '#ffff',
    borderRadius: 20,
    width: '85%',
    maxWidth: 400,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  deleteModalHeader: {
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    backgroundColor: '#f8f8f8',
  },
  deleteModalTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
    textAlign: 'center',
  },
  deleteModalBody: {
    padding: 30,
    alignItems: 'center',
  },
  deleteModalMessage: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    lineHeight: 24,
  },
  deleteModalContactName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#4D6970',
    marginVertical: 8,
    textAlign: 'center',
  },
  deleteModalButtons: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  deleteModalButton: {
    flex: 1,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteModalCancelButton: {
    borderRightWidth: 1,
    borderRightColor: '#e0e0e0',
    backgroundColor: '#f8f8f8',
  },
  deleteModalCancelText: {
    fontSize: 16,
    color: '#666',
    fontWeight: '600',
  },
  deleteModalConfirmButton: {
    backgroundColor: '#ff4444',
  },
  deleteModalConfirmText: {
    fontSize: 16,
    color: '#fff',
    fontWeight: 'bold',
  },
});
