import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const CALL_COUNTS_KEY = 'app_call_counts'; // Track calls made from the app

// Record a call for a phone number
const recordCall = async (phoneNumber: string) => {
  try {
    const cleanedNumber = phoneNumber.replace(/[^\d+]/g, '');
    const countsJson = await AsyncStorage.getItem(CALL_COUNTS_KEY);
    const callCounts: Record<string, number> = countsJson ? JSON.parse(countsJson) : {};
    
    // Increment call count for this phone number
    callCounts[cleanedNumber] = (callCounts[cleanedNumber] || 0) + 1;
    
    await AsyncStorage.setItem(CALL_COUNTS_KEY, JSON.stringify(callCounts));
  } catch (error) {
    console.error('Error recording call:', error);
  }
};

export default function MakeACall() {
  const router = useRouter();
  const params = useLocalSearchParams<{ contactName: string; phoneNumber: string }>();
  const { contactName, phoneNumber } = params;
  const [isCalling, setIsCalling] = useState(false);

  const cleanPhoneNumber = (phone: string): string => {
    // Preserve digits, +, *, #, , (pause), ; (wait), and common formatting characters
    // The tel: URL scheme supports these characters - dialers typically ignore formatting
    return phone.replace(/[^\d+*#,;()\- ]/g, '');
  };

  const makeNormalCall = async () => {
    if (!phoneNumber) {
      Alert.alert('Error', 'Phone number is missing.');
      return;
    }

    try {
      setIsCalling(true);
      // Use the phone number as-is for tel: URL - most dialers handle formatting characters
      // Only remove characters that could cause issues (like letters, special symbols)
      const cleanedNumber = cleanPhoneNumber(phoneNumber);
      
      // Keep the + sign - modern dialers support it
      const url = `tel:${cleanedNumber}`;
      
      // Record the call
      await recordCall(phoneNumber);
      
      // Try to open directly first - canOpenURL can give false negatives
      try {
        await Linking.openURL(url);
      } catch (openError) {
        // If direct open fails, check if URL is supported
        const canOpen = await Linking.canOpenURL(url);
        if (!canOpen) {
          // Try alternative format: remove + and formatting characters if device doesn't support them
          const altNumber = cleanedNumber.replace(/[^\d*#,;]/g, '');
          const altUrl = `tel:${altNumber}`;
          try {
            await Linking.openURL(altUrl);
          } catch (altError) {
            Alert.alert(
              'Cannot Make Call', 
              'This device may not support phone calls, or the phone number format is invalid. Please try calling from your phone dialer.'
            );
          }
        } else {
          throw openError;
        }
      }
    } catch (error) {
      console.error('Error making call:', error);
      Alert.alert('Error', 'Failed to initiate phone call. Please ensure you have a SIM card and phone calling is enabled.');
    } finally {
      setIsCalling(false);
    }
  };

  const makeWhatsAppCall = async () => {
    if (!phoneNumber) {
      Alert.alert('Error', 'Phone number is missing.');
      return;
    }

    try {
      setIsCalling(true);
      // Remove all non-digit characters for WhatsApp
      const cleanedNumber = phoneNumber.replace(/[^\d]/g, '');
      
      // Record the call
      await recordCall(phoneNumber);
      
      // Try WhatsApp deep link first
      const whatsappUrl = `whatsapp://send?phone=${cleanedNumber}`;
      const canOpenWhatsApp = await Linking.canOpenURL(whatsappUrl);
      
      if (canOpenWhatsApp) {
        await Linking.openURL(whatsappUrl);
      } else {
        // Fallback to web WhatsApp if app not installed
        const webUrl = `https://wa.me/${cleanedNumber}`;
        await Linking.openURL(webUrl);
      }
    } catch (error) {
      console.error('Error opening WhatsApp:', error);
      Alert.alert('Error', 'Failed to open WhatsApp.');
    } finally {
      setIsCalling(false);
    }
  };

  const handleCancel = () => {
    router.back();
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={handleCancel}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="arrow-back" size={24} color="#4A90E2" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Make a Call</Text>
        <View style={styles.placeholder} />
      </View>

      <View style={styles.content}>
        <View style={styles.contactInfo}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {contactName ? contactName.substring(0, 2).toUpperCase() : '??'}
            </Text>
          </View>
          <Text style={styles.contactName}>{contactName || 'Unknown'}</Text>
          {phoneNumber && (
            <Text style={styles.phoneNumber}>{phoneNumber}</Text>
          )}
        </View>

        <View style={styles.optionsContainer}>
          <Text style={styles.optionsTitle}>Choose how to call:</Text>

          <TouchableOpacity
            style={[styles.callButton, styles.whatsappButton]}
            onPress={makeWhatsAppCall}
            disabled={isCalling}
            activeOpacity={0.7}
          >
            <Ionicons name="logo-whatsapp" size={32} color="#fff" />
            <Text style={styles.callButtonText}>WhatsApp Call</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.callButton, styles.phoneButton]}
            onPress={makeNormalCall}
            disabled={isCalling}
            activeOpacity={0.7}
          >
            <Ionicons name="call" size={32} color="#fff" />
            <Text style={styles.callButtonText}>Phone Call</Text>
          </TouchableOpacity>
        </View>

        {isCalling && (
          <Text style={styles.callingText}>Initiating call...</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0E2A44',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 50,
    paddingHorizontal: 20,
    paddingBottom: 20,
    backgroundColor: '#173C5E',
    borderBottomWidth: 1,
    borderBottomColor: '#2D4D72',
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },
  placeholder: {
    width: 40,
  },
  content: {
    flex: 1,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactInfo: {
    alignItems: 'center',
    marginBottom: 50,
  },
  avatar: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#4A90E2',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  avatarText: {
    color: '#fff',
    fontSize: 36,
    fontWeight: 'bold',
  },
  contactName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 8,
    textAlign: 'center',
  },
  phoneNumber: {
    fontSize: 16,
    color: '#999',
    textAlign: 'center',
  },
  optionsContainer: {
    width: '100%',
    maxWidth: 400,
  },
  optionsTitle: {
    fontSize: 18,
    color: '#fff',
    marginBottom: 20,
    textAlign: 'center',
  },
  callButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    paddingHorizontal: 24,
    borderRadius: 12,
    marginBottom: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  whatsappButton: {
    backgroundColor: '#25D366',
  },
  phoneButton: {
    backgroundColor: '#4A90E2',
  },
  callButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginLeft: 12,
  },
  callingText: {
    marginTop: 20,
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
  },
});