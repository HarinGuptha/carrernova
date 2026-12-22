import { StyleSheet, Text, View } from 'react-native';
import { AuthButton } from './AuthButton';
import { useSocialSignIn } from '../hooks/useSocialSignIn';
import { colors } from '../theme';

type SocialAuthButtonsProps = {
  actionLabel: string;
};

export function SocialAuthButtons({ actionLabel }: SocialAuthButtonsProps) {
  const { loadingProvider, signInWithGoogle, signInWithGitHub } = useSocialSignIn();

  return (
    <View style={styles.container}>
      <View style={styles.dividerRow}><View style={styles.divider} /><Text style={styles.orText}>OR CONTINUE WITH</Text><View style={styles.divider} /></View>
      <AuthButton
        label={`${actionLabel} with Google`}
        loading={loadingProvider === 'google'}
        disabled={loadingProvider !== null}
        onPress={signInWithGoogle}
        variant="secondary"
      />
      <AuthButton
        label={`${actionLabel} with GitHub`}
        loading={loadingProvider === 'github'}
        disabled={loadingProvider !== null}
        onPress={signInWithGitHub}
        variant="secondary"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 24 },
  dividerRow: { alignItems: 'center', flexDirection: 'row', marginBottom: 18 },
  divider: { backgroundColor: colors.border, flex: 1, height: 1 },
  orText: { color: colors.subtle, fontSize: 9, fontWeight: '800', marginHorizontal: 10 },
});
