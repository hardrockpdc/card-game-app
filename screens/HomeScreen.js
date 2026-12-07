import React, { useCallback, useEffect, useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ScrollView,
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  Platform,
  Alert,
  BackHandler,
} from "react-native";
import { HapticTouchable as TouchableOpacity } from "../components/Haptic";
import { useFocusEffect } from "@react-navigation/native";
import {
  loadProfile,
  getDisplayName,
  hasProfileName,
  subscribeProfile,
} from "../game/profile";
import { getCoins } from "../game/wallet";
import { getDailyStatus, takeDailyBonusAutoShow } from "../game/dailyBonus";
import { checkAndClaim } from "../game/achievements";
import ProfileAvatar from "../components/ProfileAvatar";
import DailyBonusModal from "../components/DailyBonusModal";
import SuitBackground from "../components/SuitBackground";
import { highlight, highlightDim } from "../game/colors";
import { TITLE_FONT } from "../game/typography";

const PROFILE_WELCOME_MESSAGE =
  "Welcome! Set up your profile (you can change anything later)";

export default function HomeScreen({ navigation }) {
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 380;
  const isTablet = width >= 768;

  const titleSize = isSmallScreen ? 34 : isTablet ? 56 : 44;
  const subtitleSize = isSmallScreen ? 14 : 16;
  const buttonHorizontal = isSmallScreen ? 22 : isTablet ? 56 : 44;
  const buttonVertical = isSmallScreen ? 14 : 18;
  const buttonTextSize = isSmallScreen ? 18 : 20;
  const containerPadding = isSmallScreen ? 16 : 20;
  const contentMaxWidth = isTablet ? 520 : 440;

  const [profileName, setProfileName] = useState("Player");
  const [profileHasName, setProfileHasName] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [coins, setCoins] = useState(null);
  const [profile, setProfile] = useState(null);
  const [dailyClaimDay, setDailyClaimDay] = useState(null);
  const [showDailyBonus, setShowDailyBonus] = useState(false);
  const [canClaimDaily, setCanClaimDaily] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      // Sweep up any achievements earned since we were last here (e.g. right
      // after finishing a game), award their coins, then refresh the balance and
      // celebrate anything new.
      (async () => {
        const newly = await checkAndClaim();
        if (!active) return;
        const c = await getCoins();
        if (active) setCoins(c);
        if (active && newly.length > 0) {
          const lines = newly
            .map((a) => `${a.icon} ${a.name}  +${a.reward.toLocaleString()} 🪙`)
            .join("\n");
          Alert.alert(
            newly.length === 1
              ? "Achievement Unlocked!"
              : "Achievements Unlocked!",
            lines,
          );
        }
      })();
      // Daily bonus: the gift button shows while today's bonus is unclaimed,
      // and the pop-up opens by itself only once a day, so "Later" sticks.
      getDailyStatus().then(async (status) => {
        if (!active) return;
        setCanClaimDaily(status.canClaim);
        if (!status.canClaim) return;
        setDailyClaimDay(status.claimDay);
        if ((await takeDailyBonusAutoShow()) && active) {
          setShowDailyBonus(true);
        }
      });
      return () => {
        active = false;
      };
    }, []),
  );

  useEffect(() => {
    let isMounted = true;

    async function bootstrapProfile() {
      const profile = await loadProfile();

      if (!isMounted) {
        return;
      }

      setProfileName(getDisplayName(profile));
      setProfileHasName(hasProfileName(profile));
      setProfile(profile);
      setIsLoadingProfile(false);
    }

    bootstrapProfile();

    const unsubscribeProfile = subscribeProfile((profile) => {
      setProfileName(getDisplayName(profile));
      setProfileHasName(hasProfileName(profile));
      setProfile(profile);
    });
    return () => {
      isMounted = false;
      unsubscribeProfile();
    };
  }, [navigation]);

  function goToSinglePlayer() {
    if (!profileHasName) {
      navigation.navigate("Profile", {
        welcomeMessage: PROFILE_WELCOME_MESSAGE,
      });
      return;
    }

    navigation.navigate("SinglePlayerSetup");
  }

  function goToMultiplayer() {
    navigation.navigate("MultiplayerMenu");
  }

  function goToProfile() {
    navigation.navigate("Profile", {
      // Only for someone who hasn't set a name yet — the same condition
      // goToSinglePlayer uses. Sent unconditionally, it told every returning
      // player to "set up your profile" every time they opened the screen.
      welcomeMessage: profileHasName ? undefined : PROFILE_WELCOME_MESSAGE,
    });
  }

  // Android-only: an explicit way to close the app from the home screen.
  // (iOS forbids apps from terminating themselves, so the button is hidden there.)
  function handleQuit() {
    Alert.alert("Quit Card Night?", "This will close the app.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Quit",
        style: "destructive",
        onPress: () => BackHandler.exitApp(),
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <SuitBackground />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.container,
          { padding: containerPadding },
        ]}
      >
        <View style={[styles.content, { maxWidth: contentMaxWidth }]}>
          <Text style={[styles.title, { fontSize: titleSize }]}>
            Card Night
          </Text>
          <Text style={[styles.subtitle, { fontSize: subtitleSize }]}>
            Play with friends, anywhere
          </Text>

          {!isLoadingProfile && profileHasName && (
            <TouchableOpacity
              style={styles.avatarWrap}
              onPress={goToProfile}
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
            >
              <ProfileAvatar
                profile={profile}
                name={profileName}
                size={84}
                style={styles.avatarRing}
              />
            </TouchableOpacity>
          )}

          {((!isLoadingProfile && profileHasName) || coins !== null) && (
            <View style={styles.headerRow}>
              {!isLoadingProfile && profileHasName && (
                <View style={styles.namePill}>
                  <Text style={styles.namePillText}>
                    Playing as {profileName}
                  </Text>
                </View>
              )}
              {coins !== null && (
                <View style={styles.coinPill}>
                  <Text style={styles.coinPillText}>🪙</Text>
                  <Text style={styles.coinPillText}>
                    {coins.toLocaleString()}
                  </Text>
                </View>
              )}
              {canClaimDaily && dailyClaimDay !== null && (
                <TouchableOpacity
                  style={styles.giftPill}
                  onPress={() => setShowDailyBonus(true)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Claim daily bonus"
                  accessibilityHint="Opens today's daily bonus"
                >
                  <Text style={styles.coinPillText}>🎁</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.singlePlayerButton,
              {
                paddingVertical: buttonVertical,
                paddingHorizontal: buttonHorizontal,
              },
            ]}
            onPress={goToSinglePlayer}
            accessibilityRole="button"
            accessibilityLabel="Single Player"
            accessibilityHint="Opens single-player game setup"
          >
            <Text
              style={[
                styles.singlePlayerButtonText,
                { fontSize: buttonTextSize },
              ]}
            >
              Single Player
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.primaryButton,
              {
                paddingVertical: buttonVertical,
                paddingHorizontal: buttonHorizontal,
              },
            ]}
            onPress={goToMultiplayer}
            accessibilityRole="button"
            accessibilityLabel="Multiplayer"
            accessibilityHint="Opens the multiplayer menu"
          >
            <View style={styles.btnLabel}>
              <Text
                style={[styles.primaryButtonText, { fontSize: buttonTextSize }]}
              >
                🌐
              </Text>
              <Text
                style={[styles.primaryButtonText, { fontSize: buttonTextSize }]}
              >
                Multiplayer
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.profileButton,
              {
                paddingVertical: buttonVertical,
                paddingHorizontal: buttonHorizontal,
              },
            ]}
            onPress={goToProfile}
            accessibilityRole="button"
            accessibilityLabel="Profile and Shop"
            accessibilityHint="Open your profile, card themes, frames, stats, and achievements"
          >
            <View style={styles.btnLabel}>
              <Text
                style={[styles.profileButtonText, { fontSize: buttonTextSize }]}
              >
                👤
              </Text>
              <Text
                style={[styles.profileButtonText, { fontSize: buttonTextSize }]}
              >
                Profile & Shop
              </Text>
            </View>
          </TouchableOpacity>

          <View style={styles.bottomLinks}>
            <TouchableOpacity
              style={styles.bottomLink}
              onPress={() => navigation.navigate("HowToPlay")}
              accessibilityRole="button"
              accessibilityLabel="How to Play"
            >
              <View style={styles.btnLabel}>
                <Text style={styles.linkText}>📖</Text>
                <Text style={styles.linkText}>How to Play</Text>
              </View>
            </TouchableOpacity>
            {Platform.OS === "android" && (
              <TouchableOpacity
                style={styles.quitPill}
                onPress={handleQuit}
                accessibilityRole="button"
                accessibilityLabel="Quit Card Night"
              >
                <View style={styles.btnLabel}>
                  <Text style={styles.quitPillText}>✕</Text>
                  <Text style={styles.quitPillText}>Quit</Text>
                </View>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </ScrollView>

      <DailyBonusModal
        visible={showDailyBonus}
        claimDay={dailyClaimDay}
        onClose={() => setShowDailyBonus(false)}
        onClaimed={(result) => {
          setCanClaimDaily(false);
          if (result?.newBalance != null) setCoins(result.newBalance);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#1a1a2e",
  },
  scroll: {
    backgroundColor: "transparent",
  },
  container: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: TITLE_FONT,
    color: "#ffffff",
    textAlign: "center",
    marginBottom: 8,
    letterSpacing: 0.5,
    textShadowColor: "rgba(233,69,96,0.35)",
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 14,
  },
  subtitle: {
    color: "#c4c4d4",
    textAlign: "center",
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    marginBottom: 26,
  },
  // Icon + label as separate Text nodes (an emoji + text in ONE Text node can
  // render just the emoji on Android after a re-layout, e.g. returning Home).
  btnLabel: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  avatarWrap: {
    alignItems: "center",
    marginBottom: 14,
  },
  avatarRing: {
    borderWidth: 3,
    borderColor: highlight,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  quitPill: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  quitPillText: {
    color: "#ff6b81",
    fontSize: 16,
    fontWeight: "400",
  },
  namePill: {
    backgroundColor: "#16213e",
    borderWidth: 1.5,
    borderColor: "#334",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  namePillText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "bold",
  },
  coinPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#16213e",
    borderWidth: 1.5,
    borderColor: "#b8860b",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  coinPillText: {
    color: "#ffd700",
    fontSize: 13,
    fontWeight: "bold",
  },
  giftPill: {
    backgroundColor: "#16213e",
    borderWidth: 1.5,
    borderColor: "#b8860b",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  singlePlayerButton: {
    backgroundColor: "#2e9e54",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#3fbf6d",
    marginBottom: 14,
    width: "100%",
    alignItems: "center",
    maxWidth: 420,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  singlePlayerButtonText: {
    color: "#ffffff",
    fontWeight: "bold",
  },
  primaryButton: {
    backgroundColor: "#e94560",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ff6b81",
    marginBottom: 14,
    width: "100%",
    alignItems: "center",
    maxWidth: 420,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontWeight: "bold",
  },
  profileButton: {
    backgroundColor: `${highlightDim}1f`, // highlightDim @ ~12% alpha
    borderRadius: 16,
    borderWidth: 2,
    borderColor: highlightDim,
    width: "100%",
    alignItems: "center",
    maxWidth: 420,
  },
  profileButtonText: {
    color: "#d7d2ff",
    fontWeight: "bold",
  },
  bottomLinks: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    marginTop: 32,
  },
  bottomLink: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  linkText: {
    color: "#c4c4d4",
    fontSize: 16,
  },
});
