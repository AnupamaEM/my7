import { Redirect } from 'expo-router';

export default function Index() {
  // Redirect directly to Contacts screen
  return <Redirect href="/(tabs)/Contacts" />;
}
